import type { Types } from "mongoose";
import { PROCESSING_CLAIM_TTL_MS } from "@/lib/payment/claim-ttl";
import { runInTransaction } from "@/lib/db/transaction";
import { announceReturnedStock } from "@/lib/notifications/back-in-stock";
import { runAfterOrderRegistered } from "@/lib/orders/create-order";
import { refundCancelledOrder, refundPaymentsInSession } from "@/lib/orders/refund-cancelled-order";
import { refundOrphanWalletDebit } from "@/lib/payment/orphan-wallet-debit";
import { getOrCreateWallet } from "@/lib/wallet/wallet-service";
import { Cart } from "@/models/Cart";
import { Coupon } from "@/models/Coupon";
import { CouponUserUsage } from "@/models/CouponUserUsage";
import { INCLUDE_UNREGISTERED, Order, type IOrder } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { Product } from "@/models/Product";
import { User } from "@/models/User";

/**
 * سفارش سبد مشتری تا رسیدن پول «ثبت‌شده» نیست (FIX-043): در هیچ فهرستی دیده
 * نمی‌شود و سبد مشتری دست‌نخورده می‌ماند. فقط همین فایل آن را ثبت یا آزاد می‌کند.
 */

/** کالا و کد تخفیف تا این مدت برای مشتریِ داخل صفحه بانک کنار می‌مانند. */
export const CHECKOUT_HOLD_MS = 20 * 60 * 1000;

/** علامت روی Payment وقتی پول رسیده ولی ثبت سفارش خطا داده است. */
export const PAID_NOT_REGISTERED_NOTE = "manual_review_required: paid_order_not_registered";

type CheckoutOrder = IOrder & { _id: Types.ObjectId };

export type CheckoutSettlement =
  /** پول رسیده و سفارش ثبت است. */
  | "registered"
  /** پول رسیده ولی کالا دیگر نیست؛ کل مبلغ به کیف پول برگشت. */
  | "refunded"
  /** پولی نرسیده؛ کالا، کد تخفیف و سهم کیف پول آزاد شد. */
  | "released"
  /** نتیجه پرداخت همین حالا در حال بررسی است؛ دست نزن. */
  | "busy";

class OutOfStockError extends Error {}

const refundParams = (order: CheckoutOrder) => ({
  orderId: order._id,
  orderNumber: order.orderNumber,
  customerId: String(order.customer),
  performedBy: String(order.customer),
  reason: `بازگشت وجه پرداخت ناتمام سفارش #${order.orderNumber}`,
});

const loadCheckoutOrder = (orderId: Types.ObjectId | string) =>
  Order.findById(orderId, null, INCLUDE_UNREGISTERED).lean<CheckoutOrder | null>();

/**
 * سفارشی را که پولش رسیده ثبت می‌کند و همان کالاها را از سبد برمی‌دارد.
 * تکرارپذیر است: فقط یک اجرا برنده می‌شود. اگر مهلت گذشته و کالا آزاد شده باشد،
 * دوباره کنار گذاشته می‌شود و اگر دیگر موجود نباشد پول به کیف پول برمی‌گردد.
 */
export async function registerPaidCheckout(
  orderId: Types.ObjectId | string,
): Promise<"registered" | "refunded" | "unpaid"> {
  let outcome: "registered" | "already" | "unpaid";
  try {
    outcome = await runInTransaction(async (session) => {
      const options = session ? { session } : {};
      const paid = await Payment.findOne({ order: orderId, status: "paid" })
        .select("_id")
        .session(session)
        .lean();
      const order = await Order.findById(orderId, null, INCLUDE_UNREGISTERED)
        .session(session)
        .lean<CheckoutOrder | null>();
      if (!order) return "unpaid";
      if (!order.checkoutState) return "already";
      if (!paid) return "unpaid";

      // شرط روی وضعیت خوانده‌شده، تا آزادسازی یا ثبت هم‌زمان دو بار اثر نکند.
      const claimed = await Order.updateOne(
        { _id: order._id, checkoutState: order.checkoutState },
        { $unset: { checkoutState: 1, checkoutExpiresAt: 1 } },
        options,
      );
      if (claimed.modifiedCount !== 1) return "already";

      if (order.checkoutState === "released") {
        for (const item of order.items) {
          const taken = await Product.updateOne(
            {
              _id: item.product,
              variants: {
                $elemMatch: { _id: item.variantId, isActive: true, stock: { $gte: item.quantity } },
              },
            },
            { $inc: { "variants.$.stock": -item.quantity } },
            options,
          );
          if (taken.modifiedCount !== 1) throw new OutOfStockError();
        }
        // مشتری همین مبلغ را پرداخته است، پس سقف کد دوباره بررسی نمی‌شود.
        await changeCouponUsage(order, 1, options);
      }

      await removePurchasedFromCart(order, options);
      return "registered";
    });
  } catch (error) {
    if (!(error instanceof OutOfStockError)) throw error;
    const order = await loadCheckoutOrder(orderId);
    if (order) await refundCancelledOrder(refundParams(order));
    return "refunded";
  }

  if (outcome === "registered") {
    const order = await Order.findById(orderId);
    const customer = order ? await User.findById(order.customer) : null;
    if (order && customer) await runAfterOrderRegistered(order, customer);
    await Payment.updateMany(
      { order: orderId, reconciliationNote: PAID_NOT_REGISTERED_NOTE },
      { $set: { needsManualReview: false, reconciliationNote: null } },
    );
  }
  return outcome === "unpaid" ? "unpaid" : "registered";
}

/**
 * تکلیف یک سفارش پرداخت‌نشده را روشن می‌کند: اگر پول رسیده ثبت، وگرنه آزاد.
 * بعد از پرداخت ناموفق، تلاش دوباره مشتری یا پایان مهلت صدا زده می‌شود.
 */
export async function settleCheckoutOrder(
  orderId: Types.ObjectId | string,
  now = new Date(),
): Promise<CheckoutSettlement> {
  const order = await loadCheckoutOrder(orderId);
  if (!order || order.checkoutState === "released") return "released";
  if (!order.checkoutState) return "registered";

  const verifying = await Payment.exists({
    order: order._id,
    status: "processing",
    processingStartedAt: { $gte: new Date(now.getTime() - PROCESSING_CLAIM_TTL_MS) },
  });
  if (verifying) return "busy";

  await getOrCreateWallet(String(order.customer));
  const result = await runInTransaction(async (session) => {
    const options = session ? { session } : {};
    const paid = await Payment.findOne({ order: order._id, status: "paid" })
      .select("_id")
      .session(session)
      .lean();
    if (paid) return "paid";

    const claimed = await Order.updateOne(
      { _id: order._id, checkoutState: "awaiting_payment" },
      { $set: { checkoutState: "released", checkoutExpiresAt: null } },
      options,
    );
    if (claimed.modifiedCount !== 1) return "taken";

    for (const item of order.items) {
      await Product.updateOne(
        { _id: item.product, "variants._id": item.variantId },
        { $inc: { "variants.$.stock": item.quantity } },
        options,
      );
    }
    await changeCouponUsage(order, -1, options);
    await refundPaymentsInSession(refundParams(order), session);
    return "released";
  });

  if (result === "paid") {
    const registered = await registerPaidCheckout(order._id);
    return registered === "unpaid" ? "released" : registered;
  }
  if (result === "taken") {
    const current = await loadCheckoutOrder(order._id);
    return current && !current.checkoutState ? "registered" : "released";
  }

  await refundOrphanWalletDebit({
    paymentId: order.paymentInitiationPaymentId,
    customerId: String(order.customer),
    performedBy: String(order.customer),
    orderNumber: order.orderNumber,
  });
  // کالا فقط کنار گذاشته شده بود، پس علاقه‌مندان خبر نمی‌گیرند؛ کسی که در همین
  // فاصله «خبرم کن» زده باید خبر بگیرد.
  await announceReturnedStock(order.items, { alertsOnly: true });
  return "released";
}

/** همه سفارش‌های پرداخت‌نشده همین مشتری؛ قبل از تلاش تازه او برای پرداخت. */
export async function settleOwnCheckouts(customerId: string): Promise<CheckoutSettlement[]> {
  const open = await Order.find(
    { customer: customerId, checkoutState: "awaiting_payment" },
    "_id",
    INCLUDE_UNREGISTERED,
  ).lean();
  const results: CheckoutSettlement[] = [];
  for (const { _id } of open) results.push(await settleCheckoutOrder(_id));
  return results;
}

/** سفارش‌هایی که مهلت پرداختشان گذشته است. خطای یکی بقیه را متوقف نمی‌کند. */
export async function settleExpiredCheckouts(now = new Date(), limit = 50): Promise<number> {
  const expired = await Order.find(
    // شرط `status` فقط برای استفاده از Index موجود است.
    { status: "pending", checkoutState: "awaiting_payment", checkoutExpiresAt: { $lte: now } },
    "_id",
    INCLUDE_UNREGISTERED,
  )
    .sort({ checkoutExpiresAt: 1 })
    .limit(limit)
    .lean();
  let settled = 0;
  for (const { _id } of expired) {
    try {
      if ((await settleCheckoutOrder(_id, now)) !== "busy") settled += 1;
    } catch (error) {
      console.error("[checkout] settling expired order failed:", String(_id), (error as Error)?.name);
    }
  }
  return settled;
}

/** چیزهایی که سفارش پرداخت‌نشده خود مشتری کنار گذاشته است. */
export interface OwnHolds {
  /** شناسه اندازه ← تعداد */
  stock: Map<string, number>;
  /** شناسه کد تخفیف ← تعداد */
  coupons: Map<string, number>;
}

/** سبد مشتری نباید به خاطر کالایی که برای خودش کنار است «ناموجود» شود. */
export async function getOwnHolds(customerId: string | Types.ObjectId): Promise<OwnHolds> {
  const holds: OwnHolds = { stock: new Map(), coupons: new Map() };
  const open = await Order.find(
    { customer: customerId, checkoutState: "awaiting_payment" },
    "items discount",
    INCLUDE_UNREGISTERED,
  ).lean<CheckoutOrder[]>();
  const add = (map: Map<string, number>, key: string, count: number) =>
    map.set(key, (map.get(key) ?? 0) + count);
  for (const order of open) {
    for (const item of order.items) add(holds.stock, String(item.variantId), item.quantity);
    if (order.discount?.coupon) add(holds.coupons, String(order.discount.coupon), 1);
  }
  return holds;
}

type SessionOptions = Parameters<typeof Order.updateOne>[2] & object;

async function changeCouponUsage(order: CheckoutOrder, delta: 1 | -1, options: SessionOptions) {
  const coupon = order.discount?.coupon;
  if (!coupon) return;
  const atLeastOne = delta === -1 ? { $gt: 0 } : { $gte: 0 };
  await Coupon.updateOne(
    { _id: coupon, usedCount: atLeastOne },
    { $inc: { usedCount: delta } },
    options as object,
  );
  await CouponUserUsage.updateOne(
    { coupon, user: order.customer, count: atLeastOne },
    { $inc: { count: delta } },
    options as object,
  );
}

/** فقط تعداد خریده‌شده کم می‌شود؛ چیزی که مشتری بعداً اضافه کرده می‌ماند. */
async function removePurchasedFromCart(order: CheckoutOrder, options: SessionOptions) {
  const cart = await Cart.findOne({ user: order.customer }, null, options as object);
  if (!cart) return;
  for (const bought of order.items) {
    const line = cart.items.find(
      (i) =>
        String(i.product) === String(bought.product) &&
        String(i.variantId) === String(bought.variantId),
    );
    if (line) line.quantity -= bought.quantity;
  }
  cart.items = cart.items.filter((i) => i.quantity > 0) as typeof cart.items;
  if (cart.items.length === 0) cart.cartTotal = 0;
  const usedCoupon = order.discount?.coupon;
  if (cart.items.length === 0 || (usedCoupon && String(cart.appliedCoupon?.coupon) === String(usedCoupon))) {
    cart.appliedCoupon = null;
  }
  await cart.save(options as object);
}

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { NextRequest } from "next/server";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireAuthenticatedUser: async () => ({
    user: { id: session.userId, role: "customer" },
    response: null,
  }),
  requireApiUser: async () => ({
    user: { id: session.userId, _id: session.userId, role: "super_admin" },
    response: null,
  }),
}));

import { POST as addToCart } from "@/app/api/v1/cart/items/route";
import { GET as readCart } from "@/app/api/v1/cart/route";
import { POST as checkout } from "@/app/api/v1/checkout/route";
import { GET as listCustomers } from "@/app/api/v1/customers/route";
import { GET as listOrders } from "@/app/api/v1/orders/route";
import { GET as gatewayReturn } from "@/app/api/v1/payments/callback/route";
import { getOrCreateCart, recalculateCart } from "@/lib/cart/cart-service";
import { connectToDatabase } from "@/lib/db/connect";
import { CHECKOUT_HOLD_MS, settleExpiredCheckouts } from "@/lib/orders/checkout-order";
import { changeOrderStatus } from "@/lib/orders/change-order-status";
import { getOrderDetailForCustomer } from "@/lib/storefront/get-order-detail";
import { getUserOrders } from "@/lib/storefront/get-user-orders";
import { adjustWalletBalance } from "@/lib/wallet/wallet-service";
import { Cart } from "@/models/Cart";
import { Coupon } from "@/models/Coupon";
import { CouponRedemption } from "@/models/CouponRedemption";
import { CouponUserUsage } from "@/models/CouponUserUsage";
import { Notification } from "@/models/Notification";
import { INCLUDE_UNREGISTERED, Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { Product } from "@/models/Product";
import { StockAlert } from "@/models/StockAlert";
import { User } from "@/models/User";
import { Wallet } from "@/models/Wallet";
import { WalletTransaction } from "@/models/WalletTransaction";

const PRICE = 100_000;
const tag = `itest-pay-${Date.now()}`;
const productIds: mongoose.Types.ObjectId[] = [];
const userIds: mongoose.Types.ObjectId[] = [];
const couponIds: mongoose.Types.ObjectId[] = [];

/** جواب درگاه ساختگی؛ هیچ تماس واقعی نیست. */
const gateway = { requestCode: 100, verifyCode: 100, verifyCalls: 0 };
let seq = 0;

beforeAll(async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input).includes("verify")) {
      gateway.verifyCalls += 1;
      return gateway.verifyCode === 100
        ? Response.json({ data: { code: 100, ref_id: 1, card_pan: null } })
        : Response.json({ data: [], errors: { code: gateway.verifyCode, message: "لغو" } });
    }
    seq += 1;
    return gateway.requestCode === 100
      ? Response.json({ data: { code: 100, authority: `A${Date.now()}${seq}`.padEnd(36, "0") } })
      : Response.json({ data: [], errors: { code: gateway.requestCode, message: "رد شد" } });
  });
  await connectToDatabase();
  await Promise.all([Payment.syncIndexes(), CouponRedemption.syncIndexes(), Wallet.syncIndexes()]);
});

afterAll(async () => {
  vi.restoreAllMocks();
  if (mongoose.connection.readyState === 1) {
    const mine = { $in: userIds };
    await Order.deleteMany({ customer: mine });
    await Payment.deleteMany({ initiatedBy: mine });
    await WalletTransaction.deleteMany({ user: mine });
    await Wallet.deleteMany({ user: mine });
    await Notification.deleteMany({ user: mine });
    await CouponRedemption.deleteMany({ user: mine });
    await CouponUserUsage.deleteMany({ user: mine });
    await StockAlert.deleteMany({ user: mine });
    await Cart.deleteMany({ user: mine });
    await Coupon.deleteMany({ _id: { $in: couponIds } });
    await Product.deleteMany({ _id: { $in: productIds } });
    await User.deleteMany({ _id: mine });
  }
  await mongoose.disconnect();
});

async function login() {
  const phone = `0992${String(Date.now()).slice(-5)}${String(userIds.length).padStart(2, "0")}`;
  const user = await User.create({ phoneNumber: phone });
  userIds.push(user._id);
  session.userId = String(user._id);
  return { id: session.userId, phone };
}

async function makeProduct(stock: number) {
  const product = await Product.create({
    title: `فرش ${tag}`,
    slug: `${tag}-${productIds.length}`,
    category: new mongoose.Types.ObjectId(),
    status: "published",
    variants: [{ unit: "تخته", price: PRICE, stock, isActive: true }],
  });
  productIds.push(product._id);
  return product;
}

type TestProduct = Awaited<ReturnType<typeof makeProduct>>;

async function fillCart(product: TestProduct, quantity: number, couponId?: mongoose.Types.ObjectId) {
  const cart = await getOrCreateCart(session.userId);
  cart.items.push({ product: product._id, variantId: product.variants[0]._id, quantity } as never);
  if (couponId) cart.appliedCoupon = { coupon: couponId, code: "x" };
  await recalculateCart(cart);
  await cart.save();
}

async function makeCoupon() {
  const coupon = await Coupon.create({
    code: `PAY${Date.now()}${couponIds.length}`,
    discountPercentage: 10,
    usageLimit: 1,
    perUserLimit: 1,
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  couponIds.push(coupon._id);
  return coupon;
}

const viewCart = async () => (await (await readCart()).json()).data;

async function pay(body: Record<string, unknown> = {}) {
  const seen = await viewCart();
  const response = await checkout(
    new Request("http://localhost/api/v1/checkout", {
      method: "POST",
      body: JSON.stringify({
        shippingAddress: {
          recipientName: "تست",
          phoneNumber: "09120000000",
          province: "تهران",
          city: "تهران",
          addressLine: "آدرس آزمایشی",
          plaque: "5",
          postalCode: "1234567890",
        },
        paymentMethod: "online",
        expectedTotal: seen.grandTotal,
        expectedShippingMethod: seen.shipping?.method,
        ...body,
      }),
    }),
  );
  const json = await response.json();
  return {
    status: response.status,
    message: json.message as string,
    orderId: json.data?.order.id as string,
    authority: String(json.data?.payment?.paymentUrl ?? "").split("/").pop()!,
    payment: json.data?.payment,
  };
}

/** مرورگر مشتری از بانک برمی‌گردد؛ خروجی آدرس مقصد است. */
async function comeBack(authority: string) {
  const response = await gatewayReturn(
    new NextRequest(`http://localhost/api/v1/payments/callback?Authority=${authority}&Status=OK`),
  );
  const url = new URL(response.headers.get("location")!);
  return url.pathname + url.search;
}

const stockOf = async (product: TestProduct) =>
  (await Product.findById(product._id).lean())!.variants[0].stock;
const balance = async () => (await Wallet.findOne({ user: session.userId }).lean())?.balance ?? 0;
const setWallet = (amount: number) =>
  adjustWalletBalance({
    userId: session.userId,
    type: "credit",
    amount,
    reason: "تست",
    performedBy: session.userId,
  });

/** هر جایی که مشتری یا مدیر سفارش را می‌بیند. */
async function visibleEverywhere(orderId: string, phone: string) {
  const admin = await listOrders(new NextRequest("http://localhost/api/v1/orders?limit=50"));
  const adminBody = await admin.json();
  const customers = await listCustomers(
    new NextRequest(`http://localhost/api/v1/customers?search=${phone}`),
  );
  return {
    adminList: (adminBody.data as Array<{ id: string }>).some((o) => o.id === orderId),
    customerCount: (await customers.json()).data[0].ordersCount as number,
    accountList: JSON.stringify(await getUserOrders(session.userId, "all", 1)).includes(orderId),
    accountDetail: (await getOrderDetailForCustomer(orderId, session.userId)) !== null,
    adminTotal: adminBody.pagination.totalDocs === (await Order.countDocuments({})),
    count: await Order.countDocuments({ customer: session.userId }),
    aggregate: (await Order.aggregate([{ $match: { _id: new mongoose.Types.ObjectId(orderId) } }])).length,
  };
}
const NOWHERE = {
  adminList: false,
  adminTotal: true,
  customerCount: 0,
  accountList: false,
  accountDetail: false,
  count: 0,
  aggregate: 0,
};
const EVERYWHERE = {
  adminList: true,
  adminTotal: true,
  customerCount: 1,
  accountList: true,
  accountDetail: true,
  count: 1,
  aggregate: 1,
};

const afterHold = () => new Date(Date.now() + CHECKOUT_HOLD_MS + 1000);

describe("Mongo واقعی: پرداخت سبد خرید (FIX-043)", () => {
  let customer: Awaited<ReturnType<typeof login>>;
  beforeEach(async () => {
    Object.assign(gateway, { requestCode: 100, verifyCode: 100, verifyCalls: 0 });
    customer = await login();
  });

  it("پرداخت ناموفق: سفارشی دیده نمی‌شود، سبد می‌ماند و همه‌چیز آزاد می‌شود", async () => {
    const product = await makeProduct(1);
    const coupon = await makeCoupon();
    await setWallet(20_000);
    await fillCart(product, 1, coupon._id);

    const { status, orderId, authority } = await pay({ useWallet: true });
    expect(status).toBe(201);
    expect(await stockOf(product)).toBe(0);
    expect(await balance()).toBe(0);
    expect(await visibleEverywhere(orderId, customer.phone)).toEqual(NOWHERE);
    // کالا و کد برای خود مشتری کنار است، پس سبدش نباید «ناموجود» یا بی‌تخفیف شود.
    expect(await viewCart()).toMatchObject({
      grandTotal: 90_000,
      items: [{ quantity: 1, isAvailable: true }],
    });

    gateway.verifyCode = -51;
    expect(await comeBack(authority)).toBe("/cart?payment=failed");
    expect(await comeBack(authority)).toBe("/cart?payment=failed");
    expect(await stockOf(product)).toBe(1);
    expect(await balance()).toBe(20_000);
    expect((await Coupon.findById(coupon._id).lean())!.usedCount).toBe(0);
    expect((await CouponUserUsage.findOne({ user: session.userId }).lean())!.count).toBe(0);
    expect(await CouponRedemption.countDocuments({ user: session.userId })).toBe(0);
    expect(await visibleEverywhere(orderId, customer.phone)).toEqual(NOWHERE);
    expect(await Notification.countDocuments({ user: session.userId })).toBe(0);
    expect(await viewCart()).toMatchObject({ itemCount: 1, grandTotal: 90_000 });
    // مدیر هم نمی‌تواند سفارش پنهان را لغو کند و موجودی را دو بار برگرداند.
    expect(
      await changeOrderStatus({ orderId, nextStatus: "cancelled", note: "", actorId: customer.id }),
    ).toMatchObject({ ok: false, status: 404 });

    // تلاش دوباره با همان سبد و همان کد
    gateway.verifyCode = 100;
    const second = await pay();
    expect(second.status).toBe(201);
    expect(await comeBack(second.authority)).toContain("/payment/result?status=success");
    expect(await visibleEverywhere(second.orderId, customer.phone)).toEqual(EVERYWHERE);
  });

  it("پرداخت موفق: سفارش یک بار ثبت می‌شود و فقط کالاهای خریده از سبد می‌روند", async () => {
    const product = await makeProduct(5);
    const other = await makeProduct(5);
    const coupon = await makeCoupon();
    await fillCart(product, 2, coupon._id);
    const { orderId, authority } = await pay();
    await fillCart(other, 1);

    const targets = await Promise.all(Array.from({ length: 5 }, () => comeBack(authority)));
    expect(targets.some((t) => t.includes("status=success"))).toBe(true);
    expect(targets.every((t) => !t.startsWith("/cart"))).toBe(true);
    expect(gateway.verifyCalls).toBe(1);

    expect(await visibleEverywhere(orderId, customer.phone)).toEqual(EVERYWHERE);
    expect(await stockOf(product)).toBe(3);
    const cart = await viewCart();
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0].product.id).toBe(other.id);
    expect(cart.appliedCoupon).toBeNull();
    expect(await CouponRedemption.countDocuments({ order: orderId })).toBe(1);
    expect(await Notification.countDocuments({ user: session.userId })).toBe(2);

    await settleExpiredCheckouts(afterHold());
    expect(await stockOf(product)).toBe(3);
  });

  it("مشتری از صفحه بانک برنمی‌گردد: کالا تا پایان مهلت کنار است و بعد آزاد می‌شود", async () => {
    const product = await makeProduct(1);
    await setWallet(20_000);
    await fillCart(product, 1);
    const { orderId } = await pay({ useWallet: true });
    const waiting = await login();
    await StockAlert.create({
      user: waiting.id,
      product: product._id,
      variantId: product.variants[0]._id,
    });
    session.userId = customer.id;

    await settleExpiredCheckouts(new Date(Date.now() + CHECKOUT_HOLD_MS - 60_000));
    expect(await stockOf(product)).toBe(0);

    await Promise.all([settleExpiredCheckouts(afterHold()), settleExpiredCheckouts(afterHold())]);
    expect(await stockOf(product)).toBe(1);
    expect(await balance()).toBe(20_000);
    expect(await visibleEverywhere(orderId, customer.phone)).toEqual(NOWHERE);
    expect((await viewCart()).itemCount).toBe(1);
    expect(await Notification.countDocuments({ user: waiting.id })).toBe(1);
  });

  it("پول بعد از پایان مهلت می‌رسد و کالا هنوز هست: سفارش ثبت می‌شود", async () => {
    const product = await makeProduct(1);
    const coupon = await makeCoupon();
    await fillCart(product, 1, coupon._id);
    const { orderId, authority } = await pay();
    await settleExpiredCheckouts(afterHold());

    expect(await comeBack(authority)).toContain("status=success");
    expect(await stockOf(product)).toBe(0);
    expect((await Coupon.findById(coupon._id).lean())!.usedCount).toBe(1);
    expect(await visibleEverywhere(orderId, customer.phone)).toEqual(EVERYWHERE);
  });

  it("پول دیر می‌رسد و کالا فروخته شده: کل مبلغ یک بار به کیف پول می‌رود", async () => {
    const product = await makeProduct(1);
    await fillCart(product, 1);
    const { orderId, authority } = await pay();
    await settleExpiredCheckouts(afterHold());
    await Product.updateOne({ _id: product._id }, { $set: { "variants.0.stock": 0 } });

    expect(await comeBack(authority)).toBe("/cart?payment=refunded");
    expect(await comeBack(authority)).toBe("/cart?payment=refunded");
    expect(await balance()).toBe(PRICE);
    expect(await stockOf(product)).toBe(0);
    expect(await visibleEverywhere(orderId, customer.phone)).toEqual(NOWHERE);
  });

  it("تلاش دوباره بدون برگشت از بانک: تلاش قبلی جلوی خود مشتری را نمی‌گیرد", async () => {
    const product = await makeProduct(1);
    const coupon = await makeCoupon();
    await fillCart(product, 1, coupon._id);
    const first = await pay();
    const second = await pay();
    expect(second.status).toBe(201);
    expect(await stockOf(product)).toBe(0);
    const states = await Order.find({ customer: session.userId }, "checkoutState", INCLUDE_UNREGISTERED)
      .sort({ orderNumber: 1 })
      .lean();
    expect(states.map((o) => o.checkoutState)).toEqual(["released", "awaiting_payment"]);

    expect(await comeBack(second.authority)).toContain("status=success");
    // پرداخت تلاش اول هم برسد، کالا دیگر نیست و پول گم نمی‌شود.
    expect(await comeBack(first.authority)).toBe("/cart?payment=refunded");
    expect(await balance()).toBe(90_000);
  });

  it("درگاه پرداخت را شروع نمی‌کند: سفارشی نیست و سبد، موجودی و کیف پول می‌مانند", async () => {
    const product = await makeProduct(1);
    await setWallet(20_000);
    await fillCart(product, 1);
    gateway.requestCode = -9;
    const { status, message } = await pay({ useWallet: true });
    expect(status).toBe(502);
    expect(message).toContain("سفارشی ثبت نشد");
    expect(await Order.countDocuments({ customer: session.userId })).toBe(0);
    expect(await stockOf(product)).toBe(1);
    expect(await balance()).toBe(20_000);
    expect((await viewCart()).itemCount).toBe(1);
  });

  it("پرداخت کامل از کیف پول: سفارش همان لحظه ثبت و سبد خالی می‌شود", async () => {
    const product = await makeProduct(1);
    await setWallet(PRICE);
    await fillCart(product, 1);
    const { status, orderId, payment } = await pay({ useWallet: true });
    expect(status).toBe(201);
    expect(payment.paidFromWallet).toBe(true);
    expect(await visibleEverywhere(orderId, customer.phone)).toEqual(EVERYWHERE);
    expect((await viewCart()).itemCount).toBe(0);
    expect(await balance()).toBe(0);
  });

  it("برنامه بعد از رسیدن پول قطع شده: پایان مهلت سفارش را ثبت می‌کند، نه آزاد", async () => {
    const product = await makeProduct(1);
    await fillCart(product, 1);
    const { orderId, authority } = await pay();
    await Payment.updateOne({ authority }, { $set: { status: "paid", paidAt: new Date() } });
    await settleExpiredCheckouts(afterHold());
    expect(await stockOf(product)).toBe(0);
    expect(await visibleEverywhere(orderId, customer.phone)).toEqual(EVERYWHERE);
  });
});

describe("Mongo واقعی: تغییر قیمت یا تعداد در سبد (FIX-044)", () => {
  beforeEach(async () => {
    Object.assign(gateway, { requestCode: 100, verifyCode: 100, verifyCalls: 0 });
    await login();
  });

  const change = (product: TestProduct, fields: Record<string, unknown>) =>
    Product.updateOne(
      { _id: product._id },
      { $set: Object.fromEntries(Object.entries(fields).map(([k, v]) => [`variants.0.${k}`, v])) },
    );

  it("سبد تغییر قیمت و کم شدن تعداد را یک بار اعلام می‌کند", async () => {
    const product = await makeProduct(5);
    await fillCart(product, 3);
    expect((await viewCart()).changes).toEqual([]);

    await change(product, { price: 120_000, stock: 2 });
    const seen = await viewCart();
    expect(seen.items[0]).toMatchObject({ quantity: 2, isAvailable: true, finalUnitPrice: 120_000 });
    expect(seen.grandTotal).toBe(240_000);
    expect(seen.changes).toEqual([
      { itemId: seen.items[0].id, previousPrice: PRICE, previousQuantity: 3 },
    ]);
    expect((await viewCart()).changes).toEqual([]);
  });

  it("تغییر بعد از دیدن سبد: پرداخت شروع نمی‌شود و سبد تغییر را نشان می‌دهد", async () => {
    const product = await makeProduct(5);
    await fillCart(product, 1);
    const seen = await viewCart();
    await change(product, { price: 120_000 });
    const cart = await Cart.findOne({ user: session.userId }).lean();
    expect(cart!.items[0].finalUnitPrice).toBe(PRICE);

    const response = await checkout(
      new Request("http://localhost/api/v1/checkout", {
        method: "POST",
        body: JSON.stringify({
          shippingAddress: {
            recipientName: "تست",
            phoneNumber: "09120000000",
            province: "تهران",
            city: "تهران",
            addressLine: "آدرس آزمایشی",
            plaque: "5",
            postalCode: "1234567890",
          },
          paymentMethod: "online",
          expectedTotal: seen.grandTotal,
          expectedShippingMethod: seen.shipping.method,
        }),
      }),
    );
    expect(response.status).toBe(409);
    expect((await response.json()).message).toContain("بعد از بررسی مجدد");
    expect(await stockOf(product)).toBe(5);
    expect((await viewCart()).changes).toMatchObject([{ previousPrice: PRICE }]);
    expect((await pay()).status).toBe(201);
  });

  it("افزودن کالای دیگر، تغییر قیمت دیده‌نشده را گم نمی‌کند", async () => {
    const product = await makeProduct(5);
    const other = await makeProduct(5);
    await fillCart(product, 1);
    await change(product, { price: 80_000 });
    const added = await addToCart(
      new Request("http://localhost/api/v1/cart/items", {
        method: "POST",
        body: JSON.stringify({
          productId: other.id,
          variantId: String(other.variants[0]._id),
          quantity: 1,
        }),
      }),
    );
    expect((await added.json()).data.cartTotal).toBe(80_000 + PRICE);
    const seen = await viewCart();
    expect(seen.changes).toEqual([{ itemId: seen.items[0].id, previousPrice: PRICE }]);
    expect(seen.cartTotal).toBe(80_000 + PRICE);
  });

  it("کالای ناموجودشده هم اعلام می‌شود و حذف نمی‌شود", async () => {
    const product = await makeProduct(5);
    await fillCart(product, 1);
    await change(product, { stock: 0 });
    const seen = await viewCart();
    expect(seen.changes).toEqual([{ itemId: seen.items[0].id, becameUnavailable: true }]);
    expect(seen.items[0].isAvailable).toBe(false);
  });
});

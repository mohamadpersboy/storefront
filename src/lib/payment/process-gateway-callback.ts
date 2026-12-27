import { randomUUID } from "node:crypto";
import { paymentRefundKey } from "@/lib/payment/payment-keys";
import type { Types } from "mongoose";
import { Payment, type PaymentStatus } from "@/models/Payment";
import { INCLUDE_UNREGISTERED, Order, type CheckoutState } from "@/models/Order";
import { PROCESSING_CLAIM_TTL_MS } from "@/lib/payment/claim-ttl";
import { getGateway, type OnlineGatewayId } from "@/lib/payment/gateways";
import { isDigitalReceiptUsed } from "@/lib/payment/digital-receipt";
import { adjustWalletBalance } from "@/lib/wallet/wallet-service";
import { refundCancelledOrder } from "@/lib/orders/refund-cancelled-order";
import {
  PAID_NOT_REGISTERED_NOTE,
  registerPaidCheckout,
  settleCheckoutOrder,
} from "@/lib/orders/checkout-order";
import { runInTransaction } from "@/lib/db/transaction";
import { notifyPaymentResult } from "@/lib/notifications/events";

export { PROCESSING_CLAIM_TTL_MS };

/** شکل Authority زرین‌پال — ورودی غیرمعتبر قبل از هر Query رد می‌شود. */
const AUTHORITY_PATTERN = /^[A-Za-z0-9]{10,64}$/;

export type GatewayCallbackOutcome = "success" | "failed" | "pending" | "error";

export interface GatewayCallbackResult {
  outcome: GatewayCallbackOutcome;
  orderNumber?: number;
  amount?: number;
  /**
   * پرداخت سبد خرید به سفارش نرسید و مشتری باید به سبدش برگردد: `failed` یعنی
   * پولی گرفته نشد، `refunded` یعنی پول به کیف پولش رفت چون کالا تمام شده بود.
   */
  cartNotice?: "failed" | "refunded";
}

interface PaymentRow {
  _id: Types.ObjectId;
  order: Types.ObjectId;
  amount: number;
  walletAmount?: number;
  status: PaymentStatus;
  processingStartedAt?: Date | null;
}

interface OrderRow {
  _id: Types.ObjectId;
  orderNumber: number;
  customer: unknown;
  prepaymentAmount: number;
  checkoutState?: CheckoutState | null;
}

function toResult(
  outcome: GatewayCallbackOutcome,
  payment: PaymentRow | null,
  order: OrderRow | null,
): GatewayCallbackResult {
  return {
    outcome,
    ...(order ? { orderNumber: order.orderNumber } : {}),
    ...(payment ? { amount: payment.amount } : {}),
  };
}

/** نتیجه‌ی قطعی یک Payment که قبلاً پردازش شده، بدون تماس با درگاه. */
function resolveSettled(status: PaymentStatus): GatewayCallbackOutcome | null {
  if (status === "paid") return "success";
  if (status === "pending" || status === "processing") return null;
  return "failed";
}

async function notifySafely(
  payment: PaymentRow,
  order: OrderRow | null,
  success: boolean,
): Promise<void> {
  if (!order?.customer) return;
  try {
    await notifyPaymentResult({
      paymentId: String(payment._id),
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      customerId: String(order.customer),
      success,
    });
  } catch {
    // اعلان اطلاعاتی است؛ شکستش نباید نتیجه مالی را تغییر دهد.
  }
}

/**
 * جمع پرداخت‌های «paid» دیگرِ همین سفارش (سهم درگاه + کیف پول).
 * فقط برای تشخیص پرداخت اضافی (Reconciliation)؛ رفتار را تغییر نمی‌دهد.
 */
async function isOrderAlreadyCovered(payment: PaymentRow, order: OrderRow | null): Promise<boolean> {
  if (!order) return false;
  const others = await Payment.find({
    order: payment.order,
    status: "paid",
    _id: { $ne: payment._id },
  })
    .select("amount walletAmount")
    .lean<{ amount: number; walletAmount?: number }[]>();
  const paid = others.reduce((s, p) => s + p.amount + (p.walletAmount ?? 0), 0);
  return paid >= order.prepaymentAmount;
}

/** پرداختی که بعد از لغو سفارش تأیید شده، به کیف پول مشتری برمی‌گردد (تکرارپذیر). */
async function refundIfOrderCancelled(payment: PaymentRow): Promise<void> {
  // وضعیت سفارش باید «بعد از» نهایی شدن پرداخت خوانده شود، نه از خواندن اول تابع.
  const order = await Order.findById(payment.order)
    .select("orderNumber customer status")
    .lean<{ orderNumber: number; customer: unknown; status?: string } | null>();
  if (order?.status !== "cancelled" || !order.customer) return;
  try {
    await refundCancelledOrder({
      orderId: payment.order,
      orderNumber: order.orderNumber,
      customerId: String(order.customer),
      performedBy: String(order.customer),
    });
  } catch (error) {
    console.error("[payment] refund for cancelled order failed:", String(payment._id), (error as Error)?.name);
    await Payment.updateOne(
      { _id: payment._id, status: "paid" },
      {
        $set: {
          needsManualReview: true,
          reconciliationNote: "manual_review_required: paid_after_order_cancelled",
        },
      },
    );
  }
}

/**
 * نتیجه نهایی پرداخت را به سفارش سبد مشتری می‌رساند (FIX-043): پرداخت موفق
 * سفارش را ثبت می‌کند و پرداخت ناموفق کالاها را آزاد می‌کند. برای سفارش دستی پنل
 * کاری نمی‌کند. تکرارپذیر است.
 */
async function finishCheckout(
  payment: PaymentRow,
  order: OrderRow | null,
  outcome: GatewayCallbackOutcome,
): Promise<GatewayCallbackResult> {
  if (!order?.checkoutState || outcome === "pending" || outcome === "error") {
    return toResult(outcome, payment, order);
  }

  if (outcome === "failed") {
    try {
      await settleCheckoutOrder(order._id);
    } catch (error) {
      // مهلت پرداخت که تمام شود، آزادسازی دوباره انجام می‌شود.
      console.error("[payment] releasing checkout failed:", String(payment._id), (error as Error)?.name);
    }
    const refunded = payment.status === "refunded";
    return { outcome: "failed", cartNotice: refunded ? "refunded" : "failed" };
  }

  try {
    if ((await registerPaidCheckout(order._id)) === "refunded") {
      return { outcome: "failed", cartNotice: "refunded" };
    }
    return toResult("success", payment, order);
  } catch (error) {
    // پول گرفته شده ولی سفارش ثبت نشد: مدیر باید آن را ببیند.
    console.error("[payment] registering paid order failed:", String(payment._id), (error as Error)?.name);
    await Payment.updateOne(
      { _id: payment._id, status: "paid" },
      {
        $set: {
          needsManualReview: true,
          reconciliationNote: PAID_NOT_REGISTERED_NOTE,
        },
      },
    );
    return { outcome: "pending" };
  }
}

/**
 * پردازش امن و Idempotent بازگشت مشتری از درگاه (Security Phase 1).
 *
 * اصل‌ها:
 *  - ورودی Query (Status/amount) هرگز قابل اعتماد نیست؛ همیشه با درگاه
 *    و با مبلغ ذخیره‌شده Verify می‌شود.
 *  - فقط یک درخواست می‌تواند Payment را `pending → processing` ببرد
 *    (یک `findOneAndUpdate` شرطی) و فقط همان مالک (`processingToken`)
 *    می‌تواند آن را نهایی کند.
 *  - خطای موقت درگاه/شبکه Payment را failed نمی‌کند؛ pending می‌ماند.
 *  - استرداد سهم کیف پول با کلید یکتا انجام می‌شود (حداکثر یک‌بار).
 */
export async function processGatewayCallback(params: {
  authority: string | null;
  now?: Date;
  /** درگاهی که این Callback از آن آمده؛ پیش‌فرض zarinpal. رکورد باید همان `provider` را داشته باشد. */
  gateway?: OnlineGatewayId;
  /** پارامترهای خام برگشتی درگاه (سپهر: respcode، digitalreceipt، ...). */
  callbackData?: Record<string, string>;
}): Promise<GatewayCallbackResult> {
  const { authority } = params;
  const gatewayId = params.gateway ?? "zarinpal";
  const gateway = await getGateway(gatewayId);
  const now = params.now ?? new Date();

  if (!authority || !AUTHORITY_PATTERN.test(authority)) return { outcome: "error" };

  const payment = await Payment.findOne({ authority, provider: gatewayId })
    .select("order amount walletAmount status processingStartedAt")
    .lean<PaymentRow | null>();
  if (!payment) return { outcome: "error" };

  const order = await Order.findById(payment.order, null, INCLUDE_UNREGISTERED)
    .select("orderNumber customer prepaymentAmount checkoutState")
    .lean<OrderRow | null>();

  const settled = resolveSettled(payment.status);
  if (settled) return finishCheckout(payment, order, settled);

  // ── Claim اتمیک ──
  const token = randomUUID();
  const staleBefore = new Date(now.getTime() - PROCESSING_CLAIM_TTL_MS);
  const claimed = await Payment.findOneAndUpdate(
    {
      _id: payment._id,
      $or: [
        { status: "pending" },
        { status: "processing", processingStartedAt: { $lt: staleBefore } },
      ],
    },
    { $set: { status: "processing", processingToken: token, processingStartedAt: now } },
    { returnDocument: "after" },
  )
    .select("_id")
    .lean();

  if (!claimed) {
    // درخواست دیگری Claim را دارد یا Payment همین الان نهایی شد.
    const current = await Payment.findById(payment._id)
      .select("status")
      .lean<{ status: PaymentStatus } | null>();
    const done = current ? resolveSettled(current.status) : "error";
    return toResult(done ?? "pending", payment, order);
  }

  // ── Verify با درگاه؛ مبلغ همیشه از رکورد ذخیره‌شده ──
  const owned = {
    _id: payment._id,
    status: "processing" as const,
    processingToken: token,
  };
  const clear = { processingToken: null, processingStartedAt: null };

  // رسید دیجیتال تکراری (Replay رسید پرداخت دیگر): Advice نمی‌زنیم.
  const receipt = gateway.extractReceipt?.(params.callbackData) ?? null;
  if (receipt && (await isDigitalReceiptUsed(receipt, { paymentId: payment._id }))) {
    await Payment.findOneAndUpdate(owned, {
      $set: {
        status: "pending",
        needsManualReview: true,
        reconciliationNote: "manual_review_required: digital_receipt_already_used",
        ...clear,
      },
    });
    return toResult("pending", payment, order);
  }

  const verification = await gateway.verifyPayment({
    amount: payment.amount,
    authority,
    callbackData: params.callbackData,
    customerReturned: true, // این تابع فقط از Route برگشت مشتری صدا زده می‌شود
  });

  if (verification.success) {
    const covered = await isOrderAlreadyCovered(payment, order);
    const finalized = await Payment.findOneAndUpdate(
      owned,
      {
        $set: {
          status: "paid",
          refId: verification.refId,
          cardPan: verification.cardPan,
          ...(verification.digitalReceipt ? { digitalReceipt: verification.digitalReceipt } : {}),
          paidAt: now,
          failureReason: null,
          ...clear,
          // Verify موفق، هر علامت بررسی دستی قبلی را حل می‌کند.
          needsManualReview: false,
          reconciliationNote: covered ? "duplicate_payment_order_already_covered" : null,
        },
      },
      { returnDocument: "after" },
    )
      .select("_id")
      .lean();

    if (finalized) {
      const result = await finishCheckout(payment, order, "success");
      if (result.outcome === "success") {
        await refundIfOrderCancelled(payment);
        await notifySafely(payment, order, true);
      }
      return result;
    }
    // Claim از دست رفته: نتیجه را از وضعیت فعلی بخوان.
    const current = await Payment.findById(payment._id)
      .select("status")
      .lean<{ status: PaymentStatus } | null>();
    const done = current ? resolveSettled(current.status) : null;
    return toResult(done ?? "pending", payment, order);
  }

  if (verification.retryable) {
    // نتیجه قطعی نیست؛ Claim را آزاد کن تا تلاش بعدی دوباره Verify کند.
    await Payment.findOneAndUpdate(owned, { $set: { status: "pending", ...clear } });
    return toResult("pending", payment, order);
  }

  if (verification.unconfirmed) {
    // کد ناهماهنگی یا تأییدنشده (زرین‌پال -50/-53/-54 یا کدهای Advice سپهر)؛
    // پس هرگز خودکار `failed` نمی‌شوند: بدون استرداد، بدون اعلان شکست.
    // Payment `pending` می‌ماند، علامت بررسی دستی می‌گیرد و Claim آزاد
    // می‌شود تا Callback/Retry بعدی دوباره Verify کند.
    await Payment.findOneAndUpdate(owned, {
      $set: {
        status: "pending",
        needsManualReview: true,
        reconciliationNote: `manual_review_required: gateway_reported_failure_unconfirmed (code ${verification.code}: ${verification.message})`,
        ...clear,
      },
    });
    return toResult("pending", payment, order);
  }

  // ── رد قطعی درگاه: استرداد (Idempotent) + نهایی‌سازی ──
  const customerId = order?.customer ? String(order.customer) : null;
  const walletAmount = payment.walletAmount ?? 0;
  const finalized = await runInTransaction(async (session) => {
    if (walletAmount > 0 && customerId) {
      await adjustWalletBalance({
        userId: customerId,
        type: "credit",
        amount: walletAmount,
        reason: `استرداد بخش کیف پول — پرداخت سفارش #${order?.orderNumber} توسط درگاه تأیید نشد`,
        performedBy: customerId,
        idempotencyKey: paymentRefundKey(payment._id),
        session,
      });
    }
    return Payment.findOneAndUpdate(
      owned,
      { $set: { status: "failed", failureReason: verification.message, ...clear } },
      { returnDocument: "after", ...(session ? { session } : {}) },
    )
      .select("_id")
      .lean();
  });

  if (finalized) {
    // سفارش سبد ثبت نشده است؛ اعلانی با لینک آن معنا ندارد و هشدار در سبد می‌آید.
    if (order?.checkoutState) return finishCheckout(payment, order, "failed");
    await notifySafely(payment, order, false);
  }
  const current = finalized
    ? { status: "failed" as PaymentStatus }
    : await Payment.findById(payment._id).select("status").lean<{ status: PaymentStatus } | null>();
  const done = current ? resolveSettled(current.status) : null;
  return toResult(done ?? "pending", payment, order);
}

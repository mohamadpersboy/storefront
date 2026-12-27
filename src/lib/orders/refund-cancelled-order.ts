import type { ClientSession, Types } from "mongoose";
import { Payment, type PaymentStatus } from "@/models/Payment";
import { adjustWalletBalance, getOrCreateWallet } from "@/lib/wallet/wallet-service";
import { paymentRefundKey } from "@/lib/payment/payment-keys";
import { runInTransaction } from "@/lib/db/transaction";

export interface RefundCancelledOrderParams {
  orderId: Types.ObjectId;
  orderNumber: number;
  customerId: string;
  /** ادمینی که لغو کرده، یا خود مشتری وقتی پرداخت بعد از لغو رسیده است. */
  performedBy: string;
  /** متن تراکنش کیف پول؛ پیش‌فرض «لغو سفارش». */
  reason?: string;
}

interface RefundablePayment {
  _id: Types.ObjectId;
  amount: number;
  walletAmount?: number;
  status: PaymentStatus;
}

/**
 * پول سفارش لغوشده را به کیف پول مشتری برمی‌گرداند و جمع مبلغ برگشتی همین اجرا را می‌دهد.
 *
 *  - `paid` آنلاین: سهم درگاه + سهم کیف پول؛ Payment ← `refunded`.
 *  - `pending` با سهم کیف پول: فقط همان سهم؛ Payment ← `cancelled` (دیگر Verify نمی‌شود).
 *    رکورد «نیازمند بررسی دستی» دست نمی‌خورد، چون شاید پول آن در درگاه گرفته شده باشد.
 *  - پرداخت دستی (نقد، کارتخوان، کارت‌به‌کارت، چک) خودکار برنمی‌گردد: خارج از سایت دریافت شده است.
 *
 * تکرارپذیر: تغییر وضعیت شرطی است و کلید `payment-refund:<paymentId>` برای هر Payment یکتاست.
 */
export async function refundPaymentsInSession(
  params: RefundCancelledOrderParams,
  session: ClientSession | null,
): Promise<number> {
  const payments = await Payment.find({
    order: params.orderId,
    provider: { $ne: "manual" },
    $or: [
      { status: "paid" },
      { status: "pending", walletAmount: { $gt: 0 }, needsManualReview: { $ne: true } },
    ],
  })
    .select("amount walletAmount status")
    .session(session)
    .lean<RefundablePayment[]>();

  let total = 0;
  for (const payment of payments) {
    const paid = payment.status === "paid";
    const amount = (paid ? payment.amount : 0) + (payment.walletAmount ?? 0);
    if (amount <= 0) continue;

    const claimed = await Payment.findOneAndUpdate(
      { _id: payment._id, status: payment.status },
      { $set: { status: paid ? "refunded" : "cancelled" } },
      { returnDocument: "after", ...(session ? { session } : {}) },
    )
      .select("_id")
      .lean();
    if (!claimed) continue;

    await adjustWalletBalance({
      userId: params.customerId,
      type: "credit",
      amount,
      reason: params.reason ?? `بازگشت وجه لغو سفارش #${params.orderNumber}`,
      performedBy: params.performedBy,
      idempotencyKey: paymentRefundKey(payment._id),
      session,
    });
    total += amount;
  }
  return total;
}

export async function refundCancelledOrder(params: RefundCancelledOrderParams): Promise<number> {
  // کیف پول باید قبل از شروع Transaction وجود داشته باشد تا در Snapshot آن دیده شود.
  await getOrCreateWallet(params.customerId);
  return runInTransaction((session) => refundPaymentsInSession(params, session));
}

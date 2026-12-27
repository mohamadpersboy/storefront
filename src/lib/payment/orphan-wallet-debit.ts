import type { Types } from "mongoose";
import { Payment } from "@/models/Payment";
import { WalletTransaction } from "@/models/WalletTransaction";
import { adjustWalletBalance, isWalletOperationApplied } from "@/lib/wallet/wallet-service";
import { paymentRefundKey, paymentWalletDebitKey } from "@/lib/payment/payment-keys";

/**
 * اگر شروع پرداخت بعد از کسر کیف پول و قبل از ساخت Payment قطع شده باشد، همان
 * مبلغ را برمی‌گرداند. کلید استرداد یکتاست، پس تکرار اثر ندارد.
 */
export async function refundOrphanWalletDebit(params: {
  paymentId: unknown;
  customerId: string;
  performedBy: string;
  orderNumber: number;
}): Promise<void> {
  if (!params.paymentId) return;
  const paymentId = params.paymentId as Types.ObjectId;
  if (await Payment.exists({ _id: paymentId })) return;
  const debitKey = paymentWalletDebitKey(paymentId);
  if (!(await isWalletOperationApplied(params.customerId, debitKey))) return;

  const debitRow = await WalletTransaction.findOne({ idempotencyKey: debitKey })
    .select("amount")
    .lean<{ amount: number } | null>();
  if (!debitRow) return;
  await adjustWalletBalance({
    userId: params.customerId,
    type: "credit",
    amount: debitRow.amount,
    reason: `استرداد کسر یتیم کیف پول — شروع پرداخت سفارش #${params.orderNumber} ناتمام ماند`,
    performedBy: params.performedBy,
    idempotencyKey: paymentRefundKey(paymentId),
  });
}

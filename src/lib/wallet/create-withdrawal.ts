import mongoose from "mongoose";
import { WithdrawalRequest, type IWithdrawalDestination } from "@/models/WithdrawalRequest";
import {
  adjustWalletBalance,
  isWalletOperationApplied,
  WalletAdjustmentError,
} from "@/lib/wallet/wallet-service";
import { runInTransaction } from "@/lib/db/transaction";
import { withdrawalRefundKey } from "@/lib/wallet/review-withdrawal";

export function withdrawalDebitKey(withdrawalId: unknown): string {
  return `withdrawal-debit:${String(withdrawalId)}`;
}

export interface CreatedWithdrawal {
  id: string;
  amount: number;
  status: string;
}

/**
 * ثبت درخواست برداشت (Phase 5).
 *
 * شناسه درخواست قبل از کار مالی ساخته می‌شود؛ کسر کیف پول با کلید یکتای
 * `withdrawal-debit:<id>` و جبران با `withdrawal-refund:<id>` (همان کلید رد ادمین:
 * هر برداشت حداکثر یک‌بار استرداد می‌گیرد) انجام می‌شود.
 *
 *  - Replica Set: کسر و ساخت درخواست در یک Transaction (همه یا هیچ).
 *  - Standalone (بدون Transaction): اگر ساخت درخواست بعد از کسر شکست بخورد،
 *    کسر با کلید یکتا جبران می‌شود. جبران فقط وقتی انجام می‌شود که کسر واقعاً
 *    اعمال شده باشد؛ در حالت Transaction کسر Rollback شده و پولی ساخته نمی‌شود.
 *
 * باقی‌مانده: کرش پروسه دقیقاً بین کسر و ساخت درخواست (فقط بدون Transaction)
 * یک کسر بدون درخواست می‌گذارد. شناسایی: ردیف `WalletTransaction` با کلید
 * `withdrawal-debit:*` که `WithdrawalRequest` هم‌شناسه ندارد.
 */
export async function createWithdrawal(params: {
  userId: string;
  amount: number;
  destination: IWithdrawalDestination;
}): Promise<CreatedWithdrawal> {
  const { userId, amount, destination } = params;
  const withdrawalId = new mongoose.Types.ObjectId();

  try {
    return await runInTransaction(async (session) => {
      await adjustWalletBalance({
        userId,
        type: "debit",
        amount,
        reason: "درخواست برداشت — در انتظار بررسی و واریز توسط ادمین",
        performedBy: userId,
        idempotencyKey: withdrawalDebitKey(withdrawalId),
        session,
      });
      const [created] = await WithdrawalRequest.create(
        [{ _id: withdrawalId, user: userId, amount, destination, status: "pending" }],
        session ? { session } : undefined,
      );
      return { id: String(created._id), amount: created.amount, status: created.status };
    });
  } catch (error) {
    if (error instanceof WalletAdjustmentError) throw error; // هیچ اثر مالی‌ای اعمال نشده
    try {
      if (await isWalletOperationApplied(userId, withdrawalDebitKey(withdrawalId))) {
        await adjustWalletBalance({
          userId,
          type: "credit",
          amount,
          reason: "استرداد کسر برداشت — ثبت درخواست ناموفق بود",
          performedBy: userId,
          idempotencyKey: withdrawalRefundKey(withdrawalId),
        });
      }
    } catch (refundError) {
      console.error(
        "[withdrawal/create] refund failed — manual review needed, withdrawalId:",
        String(withdrawalId),
        (refundError as Error)?.name,
      );
    }
    throw error;
  }
}

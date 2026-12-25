import { runInTransaction } from "@/lib/db/transaction";
import { notifyReferralReward } from "@/lib/notifications/events";
import { recentPeriods, type RewardPeriod } from "@/lib/referrals/period";
import { getPendingRewards, LISTED_PERIODS, periodState, type PendingReward } from "@/lib/referrals/rewards";
import { referralRewardKey } from "@/lib/wallet/wallet-keys";
import { adjustWalletBalance, getOrCreateWallet } from "@/lib/wallet/wallet-service";
import { ReferralPayout } from "@/models/ReferralPayout";

export type PayRewardsResult =
  | { kind: "unknown_period" }
  | { kind: "not_payable"; period: RewardPeriod }
  | { kind: "nothing_to_pay"; period: RewardPeriod }
  /** جمع پاداش از زمان باز شدن صفحه عوض شده؛ مالک باید عدد تازه را ببیند. */
  | { kind: "total_changed"; period: RewardPeriod; total: number }
  | { kind: "done"; period: RewardPeriod; paidCount: number; paidTotal: number; failedCount: number };

/** `false` یعنی درخواست هم‌زمان دیگری همین پاداش را پرداخته است. */
async function payOne(
  period: RewardPeriod,
  reward: PendingReward,
  percentage: number,
  actorId: string,
): Promise<boolean> {
  // ساخت کیف پول تازه بیرون از Transaction، چون برخورد هم‌زمانش آن را باطل می‌کند.
  await getOrCreateWallet(reward.referrerId);
  try {
    const payout = await runInTransaction(async (session) => {
      await adjustWalletBalance({
        userId: reward.referrerId,
        type: "credit",
        amount: reward.amount,
        reason: `پاداش دعوت دوستان، ${period.label}`,
        performedBy: actorId,
        idempotencyKey: referralRewardKey(period.key, reward.referrerId),
        session,
      });
      const [created] = await ReferralPayout.create(
        [
          {
            period: period.key,
            referrer: reward.referrerId,
            amount: reward.amount,
            percentage,
            lines: reward.lines.map((l) => ({
              invitee: l.inviteeId,
              order: l.orderId,
              orderNumber: l.orderNumber,
              base: l.base,
              reward: l.reward,
            })),
            paidBy: actorId,
          },
        ],
        session ? { session } : {},
      );
      return created!;
    });
    await notifyReferralReward({
      payoutId: payout._id,
      periodKey: period.key,
      periodLabel: period.label,
      referrerId: reward.referrerId,
      amount: reward.amount,
    });
    return true;
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) return false;
    throw error;
  }
}

/**
 * واریز پاداش یک دوره به کیف پول دعوت‌کننده‌ها. فقط با تأیید مالک در
 * پنل صدا زده می‌شود (قانون مالک: پرداخت خودکار نیست). هر دعوت‌کننده
 * Transaction جدا دارد: خطای یکی بقیه را متوقف نمی‌کند و تأیید دوباره،
 * فقط جامانده‌ها را می‌پردازد.
 */
export async function payPeriodRewards(params: {
  periodKey: string;
  expectedTotal: number;
  actorId: string;
  now?: Date;
}): Promise<PayRewardsResult> {
  const now = params.now ?? new Date();
  const period = recentPeriods(now, LISTED_PERIODS).find((p) => p.key === params.periodKey);
  if (!period) return { kind: "unknown_period" };
  if (periodState(period, now) !== "payable") return { kind: "not_payable", period };

  const { pending, percentage } = await getPendingRewards(period);
  if (pending.length === 0) return { kind: "nothing_to_pay", period };
  const total = pending.reduce((sum, p) => sum + p.amount, 0);
  if (total !== params.expectedTotal) return { kind: "total_changed", period, total };

  let paidCount = 0;
  let paidTotal = 0;
  let failedCount = 0;
  for (const reward of pending) {
    try {
      if (await payOne(period, reward, percentage, params.actorId)) {
        paidCount += 1;
        paidTotal += reward.amount;
      }
    } catch (error) {
      failedCount += 1;
      console.error("[referral/pay] failed:", reward.referrerId, (error as Error)?.name);
    }
  }
  return { kind: "done", period, paidCount, paidTotal, failedCount };
}

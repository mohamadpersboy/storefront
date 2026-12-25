import type { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { Referral } from "@/models/Referral";
import { ReferralPayout } from "@/models/ReferralPayout";
import { getReferralSettings } from "@/models/ReferralSettings";
import { lastClosedPeriod } from "@/lib/referrals/period";
import { computeRewardLines } from "@/lib/referrals/rewards";

export type ReferralInviteeSummary = {
  id: string;
  displayName: string;
  /** پاداش خرید این دوست در آخرین دوره. مبلغ خرید او عمداً هرگز به دعوت‌کننده داده نمی‌شود. */
  reward: number;
};

export type ReferralPageData = {
  /** `null` یعنی هنوز اولین خرید خودِ کاربر کامل نشده — کد رفرال هنوز وجود ندارد. */
  referralCode: string | null;
  invitees: ReferralInviteeSummary[];
  /** آخرین دوره تمام‌شده. */
  period: {
    label: string;
    total: number;
    isPaid: boolean;
  };
};

type LeanInvitee = { _id: Types.ObjectId; fullName?: string; phoneNumber: string };

type LeanReferral = {
  _id: Types.ObjectId;
  invitee: LeanInvitee | null;
};

/** شمارهٔ موبایل را برای نمایش عمومی جزئی می‌پوشاند (مثلاً 0912***4321). */
function maskPhoneNumber(phoneNumber: string): string {
  if (phoneNumber.length < 7) return phoneNumber;
  return `${phoneNumber.slice(0, 4)}***${phoneNumber.slice(-4)}`;
}

export async function getReferralPageData(
  userId: string,
  referralCode: string | null,
  now: Date = new Date(),
): Promise<ReferralPageData> {
  await connectToDatabase();
  const period = lastClosedPeriod(now);

  const [referrals, payout, settings] = await Promise.all([
    Referral.find({ referrer: userId })
      .sort({ createdAt: -1 })
      .populate({ path: "invitee", select: "fullName phoneNumber" })
      .lean<LeanReferral[]>(),
    ReferralPayout.findOne({ period: period.key, referrer: userId }).select("amount lines").lean(),
    getReferralSettings(),
  ]);

  // دوره پرداخت‌شده از Snapshot خوانده می‌شود تا با مبلغ کیف پول یکی باشد.
  const lines = payout
    ? payout.lines.map((l) => ({ inviteeId: String(l.invitee), reward: l.reward }))
    : await computeRewardLines({
        from: period.start,
        to: period.end,
        percentage: settings.rewardPercentage,
        months: settings.rewardMonths,
        referrerId: userId,
      });

  const rewardByInvitee = new Map<string, number>();
  for (const line of lines) {
    rewardByInvitee.set(line.inviteeId, (rewardByInvitee.get(line.inviteeId) ?? 0) + line.reward);
  }

  return {
    referralCode,
    invitees: referrals
      .filter((r): r is LeanReferral & { invitee: LeanInvitee } => r.invitee !== null)
      .map((r) => ({
        id: String(r._id),
        displayName: r.invitee.fullName?.trim() || maskPhoneNumber(r.invitee.phoneNumber),
        reward: rewardByInvitee.get(String(r.invitee._id)) ?? 0,
      })),
    period: {
      label: period.label,
      total: payout?.amount ?? lines.reduce((sum, l) => sum + l.reward, 0),
      isPaid: Boolean(payout),
    },
  };
}

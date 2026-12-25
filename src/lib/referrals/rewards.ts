import type { Types } from "mongoose";
import { Order } from "@/models/Order";
import { Referral } from "@/models/Referral";
import { ReferralPayout, type IReferralPayout } from "@/models/ReferralPayout";
import { getReferralSettings } from "@/models/ReferralSettings";
import { User } from "@/models/User";
import { formatTehranDate } from "@/lib/dashboard/tehran-period";
import { isInRewardWindow, orderReward, rewardBase } from "@/lib/referrals/reward-math";
import { lastClosedPeriod, periodOf, recentPeriods, type RewardPeriod } from "@/lib/referrals/period";

/** دوره جاری و دوازده دوره قبل در پنل دیده می‌شوند. */
export const LISTED_PERIODS = 13;

export interface RewardLine {
  periodKey: string;
  referrerId: string;
  inviteeId: string;
  orderId: string;
  orderNumber: number;
  base: number;
  reward: number;
}

type LeanRewardOrder = {
  _id: Types.ObjectId;
  customer: Types.ObjectId;
  orderNumber: number;
  subtotal: number;
  discount?: { amount: number } | null;
  createdAt: Date;
  statusHistory: { status: string; changedAt: Date }[];
};

/**
 * پاداش سفارش‌های تحویل‌شده در یک بازه، با درصد و مدت فعلی تنظیمات.
 * فقط سفارشی حساب می‌شود که همین حالا هم «تحویل‌شده» است؛ مرجوعی قبل
 * از پرداخت خودبه‌خود کنار می‌رود. `referrerId` نتیجه را به یک
 * دعوت‌کننده محدود می‌کند.
 */
export async function computeRewardLines(params: {
  from: Date;
  to: Date;
  percentage: number;
  months: number | null;
  referrerId?: string;
}): Promise<RewardLine[]> {
  const { from, to, percentage, months, referrerId } = params;
  if (percentage <= 0) return [];

  const ownInvitees = referrerId
    ? (await Referral.find({ referrer: referrerId }).select("invitee").lean()).map((r) => r.invitee)
    : null;
  if (ownInvitees?.length === 0) return [];

  const orders = await Order.find({
    status: "delivered",
    statusHistory: { $elemMatch: { status: "delivered", changedAt: { $gte: from, $lt: to } } },
    ...(ownInvitees ? { customer: { $in: ownInvitees } } : {}),
  })
    .select("customer orderNumber subtotal discount.amount createdAt statusHistory.status statusHistory.changedAt")
    .sort({ orderNumber: 1 })
    .lean<LeanRewardOrder[]>();
  if (orders.length === 0) return [];

  const referrals = await Referral.find({ invitee: { $in: orders.map((o) => o.customer) } })
    .select("referrer invitee createdAt")
    .lean();
  const byInvitee = new Map(referrals.map((r) => [String(r.invitee), r]));

  return orders.flatMap((order) => {
    const referral = byInvitee.get(String(order.customer));
    if (!referral || !isInRewardWindow(order.createdAt, referral.createdAt, months)) return [];
    const deliveredAt = order.statusHistory.find((h) => h.status === "delivered")!.changedAt;
    const base = rewardBase(order);
    const reward = orderReward(base, percentage);
    if (reward <= 0) return [];
    return [
      {
        periodKey: periodOf(deliveredAt).key,
        referrerId: String(referral.referrer),
        inviteeId: String(referral.invitee),
        orderId: String(order._id),
        orderNumber: order.orderNumber,
        base,
        reward,
      },
    ];
  });
}

export interface PendingReward {
  referrerId: string;
  amount: number;
  lines: RewardLine[];
}

/** ردیف‌های یک دوره را برای هر دعوت‌کننده جمع می‌کند؛ پرداخت‌شده‌ها کنار می‌روند. */
export function groupPendingRewards(lines: RewardLine[], paidReferrerIds: Set<string>): PendingReward[] {
  const groups = new Map<string, PendingReward>();
  for (const line of lines) {
    if (paidReferrerIds.has(line.referrerId)) continue;
    const group = groups.get(line.referrerId) ?? { referrerId: line.referrerId, amount: 0, lines: [] };
    group.amount += line.reward;
    group.lines.push(line);
    groups.set(line.referrerId, group);
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount);
}

/** پاداش‌های پرداخت‌نشده یک دوره، با تنظیمات فعلی. */
export async function getPendingRewards(period: RewardPeriod) {
  const settings = await getReferralSettings();
  const [lines, paid] = await Promise.all([
    computeRewardLines({
      from: period.start,
      to: period.end,
      percentage: settings.rewardPercentage,
      months: settings.rewardMonths,
    }),
    ReferralPayout.find({ period: period.key }).select("referrer").lean(),
  ]);
  return {
    percentage: settings.rewardPercentage,
    pending: groupPendingRewards(lines, new Set(paid.map((p) => String(p.referrer)))),
  };
}

export interface RewardOverviewLine {
  orderId: string;
  orderNumber: number;
  inviteeName: string | null;
  inviteePhone: string | null;
  base: number;
  reward: number;
}

export interface RewardOverviewRow {
  referrerId: string;
  fullName: string | null;
  phoneNumber: string | null;
  friendsCount: number;
  amount: number;
  percentage: number;
  paidAt: string | null;
  lines: RewardOverviewLine[];
}

export interface RewardOverview {
  enabled: boolean;
  percentage: number;
  periods: { key: string; label: string; state: PeriodState; unpaidTotal: number }[];
  selected: {
    key: string;
    label: string;
    state: PeriodState;
    /** «۱ دی ۱۴۰۵» */
    payableAtLabel: string;
    unpaidTotal: number;
    paidTotal: number;
    rows: RewardOverviewRow[];
  };
}

/** `open`: دوره تمام نشده. `closed`: تمام شده، روز پرداخت نرسیده. `payable`: قابل پرداخت. */
export type PeriodState = "open" | "closed" | "payable";

export function periodState(period: RewardPeriod, now: Date): PeriodState {
  if (now < period.end) return "open";
  return now < period.payableAt ? "closed" : "payable";
}

/** داده صفحه «پاداش دعوت» پنل. */
export async function getRewardOverview(now: Date, selectedKey?: string): Promise<RewardOverview> {
  const periods = recentPeriods(now, LISTED_PERIODS);
  const selected = periods.find((p) => p.key === selectedKey) ?? lastClosedPeriod(now);
  const settings = await getReferralSettings();

  const [allLines, payouts] = await Promise.all([
    computeRewardLines({
      from: periods.at(-1)!.start,
      to: periods[0]!.end,
      percentage: settings.rewardPercentage,
      months: settings.rewardMonths,
    }),
    ReferralPayout.find({ period: { $in: periods.map((p) => p.key) } }).lean<
      (IReferralPayout & { _id: Types.ObjectId })[]
    >(),
  ]);

  const pendingOf = (key: string) =>
    groupPendingRewards(
      allLines.filter((l) => l.periodKey === key),
      new Set(payouts.filter((p) => p.period === key).map((p) => String(p.referrer))),
    );
  const sum = (items: { amount: number }[]) => items.reduce((total, item) => total + item.amount, 0);

  const pending = pendingOf(selected.key);
  const paid = payouts.filter((p) => p.period === selected.key);

  const userIds = new Set([
    ...pending.flatMap((p) => [p.referrerId, ...p.lines.map((l) => l.inviteeId)]),
    ...paid.flatMap((p) => [String(p.referrer), ...p.lines.map((l) => String(l.invitee))]),
  ]);
  const users = await User.find({ _id: { $in: [...userIds] } }).select("fullName phoneNumber").lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));

  const toRow = (
    referrerId: string,
    amount: number,
    percentage: number,
    paidAt: Date | null,
    lines: { inviteeId: string; orderId: string; orderNumber: number; base: number; reward: number }[],
  ): RewardOverviewRow => {
    const referrer = userById.get(referrerId);
    return {
      referrerId,
      fullName: referrer?.fullName ?? null,
      phoneNumber: referrer?.phoneNumber ?? null,
      friendsCount: new Set(lines.map((l) => l.inviteeId)).size,
      amount,
      percentage,
      paidAt: paidAt?.toISOString() ?? null,
      lines: lines.map((l) => ({
        orderId: l.orderId,
        orderNumber: l.orderNumber,
        inviteeName: userById.get(l.inviteeId)?.fullName ?? null,
        inviteePhone: userById.get(l.inviteeId)?.phoneNumber ?? null,
        base: l.base,
        reward: l.reward,
      })),
    };
  };

  return {
    enabled: settings.enabled,
    percentage: settings.rewardPercentage,
    periods: periods.map((p) => ({
      key: p.key,
      label: p.label,
      state: periodState(p, now),
      unpaidTotal: sum(pendingOf(p.key)),
    })),
    selected: {
      key: selected.key,
      label: selected.label,
      state: periodState(selected, now),
      payableAtLabel: formatTehranDate(selected.payableAt),
      unpaidTotal: sum(pending),
      paidTotal: sum(paid),
      rows: [
        ...pending.map((p) => toRow(p.referrerId, p.amount, settings.rewardPercentage, null, p.lines)),
        ...paid.map((p) =>
          toRow(
            String(p.referrer),
            p.amount,
            p.percentage,
            p.createdAt,
            p.lines.map((l) => ({
              inviteeId: String(l.invitee),
              orderId: String(l.order),
              orderNumber: l.orderNumber,
              base: l.base,
              reward: l.reward,
            })),
          ),
        ),
      ],
    },
  };
}

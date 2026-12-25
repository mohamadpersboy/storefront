import { jalaliDayOf, startOfJalaliDay } from "@/lib/dashboard/tehran-period";
import { jalaliMonthLength } from "@/lib/utils/jalali";

/** مبنای پاداش: مبلغ کالاها بعد از تخفیف، بدون هزینه ارسال. */
export function rewardBase(order: { subtotal: number; discount?: { amount: number } | null }): number {
  return Math.max(0, order.subtotal - (order.discount?.amount ?? 0));
}

/**
 * پاداش یک سفارش به تومان، گردشده رو به پایین. درصد حداکثر دو رقم
 * اعشار دارد، پس با عدد صحیح حساب می‌شود تا خطای اعشار تومانی کم نکند.
 */
export function orderReward(base: number, percentage: number): number {
  return Math.floor((base * Math.round(percentage * 100)) / 10_000);
}

/**
 * پایان مهلت پاداش یک دعوت: پایان همان روز شمسی، `months` ماه بعد.
 * `null` یعنی همیشه. روز ۳۱ در ماه کوتاه‌تر، آخرین روز آن ماه است.
 */
export function rewardWindowEnd(invitedAt: Date, months: number | null): Date | null {
  if (months === null) return null;
  const { jy, jm, jd } = jalaliDayOf(invitedAt);
  const index = jy * 12 + (jm - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const length = jalaliMonthLength(year, month);
  if (jd < length) return startOfJalaliDay(year, month, jd + 1);
  const next = index + 1;
  return startOfJalaliDay(Math.floor(next / 12), (next % 12) + 1, 1);
}

/** آیا سفارشی که در `orderedAt` ثبت شده در مهلت پاداش این دعوت است؟ */
export function isInRewardWindow(orderedAt: Date, invitedAt: Date, months: number | null): boolean {
  const end = rewardWindowEnd(invitedAt, months);
  return end === null || orderedAt < end;
}

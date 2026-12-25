import { jalaliDayOf, startOfJalaliDay } from "@/lib/dashboard/tehran-period";
import { toPersianDigits } from "@/lib/utils/format";
import { PERSIAN_MONTH_NAMES } from "@/lib/utils/jalali";

/**
 * دوره پاداش دعوت دوستان (قانون مالک): از شروع روز ۲۴ یک ماه شمسی تا
 * پایان روز ۲۳ ماه بعد، به وقت تهران و فقط بر اساس روز تحویل سفارش.
 * پرداخت هر دوره از روز اول ماه بعد ممکن است.
 */
export const LAST_DAY_OF_PERIOD = 23;

export interface RewardPeriod {
  /** `YYYY-MM` شمسیِ ماهی که دوره در روز ۲۳ آن تمام می‌شود. */
  key: string;
  start: Date;
  /** پایان دوره؛ خود این لحظه جزو دوره بعد است. */
  end: Date;
  /** از این لحظه می‌توان پاداش دوره را پرداخت کرد. */
  payableAt: Date;
  /** «۲۴ آبان تا ۲۳ آذر ۱۴۰۵» */
  label: string;
}

/** شماره پیاپی ماه، تا جمع و تفریق ماه ساده بماند. */
const toMonthIndex = (jy: number, jm: number) => jy * 12 + (jm - 1);
const fromMonthIndex = (index: number) => ({ jy: Math.floor(index / 12), jm: (index % 12) + 1 });

function buildPeriod(monthIndex: number): RewardPeriod {
  const month = fromMonthIndex(monthIndex);
  const previous = fromMonthIndex(monthIndex - 1);
  const next = fromMonthIndex(monthIndex + 1);
  const startYear = previous.jy === month.jy ? "" : ` ${previous.jy}`;
  return {
    key: `${month.jy}-${String(month.jm).padStart(2, "0")}`,
    start: startOfJalaliDay(previous.jy, previous.jm, LAST_DAY_OF_PERIOD + 1),
    end: startOfJalaliDay(month.jy, month.jm, LAST_DAY_OF_PERIOD + 1),
    payableAt: startOfJalaliDay(next.jy, next.jm, 1),
    label: toPersianDigits(
      `${LAST_DAY_OF_PERIOD + 1} ${PERSIAN_MONTH_NAMES[previous.jm - 1]}${startYear} تا ` +
        `${LAST_DAY_OF_PERIOD} ${PERSIAN_MONTH_NAMES[month.jm - 1]} ${month.jy}`,
    ),
  };
}

function monthIndexOf(date: Date): number {
  const { jy, jm, jd } = jalaliDayOf(date);
  return toMonthIndex(jy, jm) + (jd > LAST_DAY_OF_PERIOD ? 1 : 0);
}

/** دوره‌ای که این لحظه در آن است. */
export function periodOf(date: Date): RewardPeriod {
  return buildPeriod(monthIndexOf(date));
}

/** آخرین دوره‌ای که تمام شده است. */
export function lastClosedPeriod(now: Date): RewardPeriod {
  return buildPeriod(monthIndexOf(now) - 1);
}

/** دوره جاری و دوره‌های قبل از آن؛ تازه‌ترین اول. */
export function recentPeriods(now: Date, count: number): RewardPeriod[] {
  const current = monthIndexOf(now);
  return Array.from({ length: count }, (_, i) => buildPeriod(current - i));
}

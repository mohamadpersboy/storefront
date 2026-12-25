import { jalaaliMonthLength, toGregorian, toJalaali } from "jalaali-js";
import { zonedTimeToUtc } from "@/lib/notifications/dates";
import { getZonedParts, localDateKey } from "@/lib/notifications/timezone";
import { PERSIAN_MONTH_NAMES } from "@/lib/utils/jalali";
import { toPersianDigits } from "@/lib/utils/format";

/** گزارش فروش همیشه به وقت تهران و تقویم شمسی است، مستقل از TZ سرور. */
export const BUSINESS_TIME_ZONE = "Asia/Tehran";
export const TREND_DAYS = 7;

const DAY_MS = 86_400_000;

export interface TehranDay {
  /** `YYYY-MM-DD` میلادی به وقت تهران؛ هم‌شکل خروجی `$dateToString`. */
  key: string;
  /** نام روز هفته، برای محور نمودار. */
  label: string;
}

export interface TehranPeriods {
  todayKey: string;
  /** لحظه شروع ماه شمسی جاری (UTC). */
  monthStart: Date;
  /** کلید همه روزهای ماه شمسی جاری. */
  monthKeys: Set<string>;
  /** هفت روز اخیر، قدیمی‌ترین اول؛ آخرین عضو امروز است. */
  trendDays: TehranDay[];
  trendStart: Date;
}

const keyOf = (utcMidnight: number) => new Date(utcMidnight).toISOString().slice(0, 10);

function startOfDay(utcMidnight: number): Date {
  const d = new Date(utcMidnight);
  return zonedTimeToUtc(
    { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: 0, minute: 0, second: 0, ms: 0 },
    BUSINESS_TIME_ZONE,
  );
}

export function getTehranPeriods(now: Date): TehranPeriods {
  const p = getZonedParts(now, BUSINESS_TIME_ZONE);
  // روزهای تقویمی با «نیمه‌شب UTC» نشان داده می‌شوند تا جمع و تفریق روز ساده بماند.
  const today = Date.UTC(p.year, p.month - 1, p.day);
  const { jy, jm } = toJalaali(p.year, p.month, p.day);
  const first = toGregorian(jy, jm, 1);
  const monthFirst = Date.UTC(first.gy, first.gm - 1, first.gd);
  const weekday = new Intl.DateTimeFormat("fa-IR", { weekday: "long", timeZone: "UTC" });
  const trend = Array.from({ length: TREND_DAYS }, (_, i) => today - (TREND_DAYS - 1 - i) * DAY_MS);

  return {
    todayKey: keyOf(today),
    monthStart: startOfDay(monthFirst),
    monthKeys: new Set(
      Array.from({ length: jalaaliMonthLength(jy, jm) }, (_, i) => keyOf(monthFirst + i * DAY_MS)),
    ),
    trendDays: trend.map((day) => ({ key: keyOf(day), label: weekday.format(new Date(day)) })),
    trendStart: startOfDay(trend[0]!),
  };
}

/** روز یک لحظه به وقت تهران، `YYYY-MM-DD` میلادی. */
export function tehranDayKey(date: Date): string {
  return localDateKey(date, BUSINESS_TIME_ZONE);
}

/** `days` روز اخیر تهران، با خود امروز. */
export function getTehranDayRange(now: Date, days: number): { fromKey: string; toKey: string; from: Date } {
  const p = getZonedParts(now, BUSINESS_TIME_ZONE);
  const today = Date.UTC(p.year, p.month - 1, p.day);
  const first = today - (days - 1) * DAY_MS;
  return { fromKey: keyOf(first), toKey: keyOf(today), from: startOfDay(first) };
}

/** لحظه شروع یک روز شمسی به وقت تهران (UTC). */
export function startOfJalaliDay(jy: number, jm: number, jd: number): Date {
  const g = toGregorian(jy, jm, jd);
  return startOfDay(Date.UTC(g.gy, g.gm - 1, g.gd));
}

/** روز شمسی یک لحظه به وقت تهران. */
export function jalaliDayOf(date: Date): { jy: number; jm: number; jd: number } {
  const p = getZonedParts(date, BUSINESS_TIME_ZONE);
  return toJalaali(p.year, p.month, p.day);
}

/** «۳ دی ۱۴۰۵» به وقت تهران. */
export function formatTehranDate(date: Date): string {
  const { jy, jm, jd } = jalaliDayOf(date);
  return toPersianDigits(`${jd} ${PERSIAN_MONTH_NAMES[jm - 1]} ${jy}`);
}

/** «۳ دی ۱۴۰۵، ۱۴:۰۵» به وقت تهران. */
export function formatTehranDateTime(date: Date): string {
  const p = getZonedParts(date, BUSINESS_TIME_ZONE);
  const { jy, jm, jd } = toJalaali(p.year, p.month, p.day);
  const time = `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  return toPersianDigits(`${jd} ${PERSIAN_MONTH_NAMES[jm - 1]} ${jy}، ${time}`);
}

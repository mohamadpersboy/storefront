import type { IPricePoint } from "@/models/PriceHistory";

const TIME_ZONE = "Asia/Tehran";

export interface PriceChartPoint {
  /** جای نقطه در نمودار، بر حسب درصد (۰ = شروع ثبت، ۱۰۰ = امروز). */
  x: number;
  /** ۰ = بالاترین قیمت، ۱۰۰ = پایین‌ترین قیمت. */
  y: number;
  price: number;
  date: string;
  time: string;
}

export interface PriceChartData {
  points: PriceChartPoint[];
  startDate: string;
  startsToday: boolean;
}

function dayParts(date: Date, withYear: boolean): string {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  }).format(date);
}

function yearOf(date: Date): string {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone: TIME_ZONE,
    year: "numeric",
  }).format(date);
}

/** نقطه‌ها را برای نمایش آماده می‌کند. متن تاریخ روی سرور ساخته می‌شود تا با مرورگر فرق نکند. */
export function buildPriceChart(points: IPricePoint[], now: Date): PriceChartData | null {
  const first = points[0];
  if (!first) return null;

  const start = first.at.getTime();
  const span = Math.max(now.getTime() - start, 1);
  const prices = points.map((p) => p.price);
  const max = Math.max(...prices);
  const range = max - Math.min(...prices);
  const label = (date: Date) => dayParts(date, yearOf(date) !== yearOf(now));

  return {
    points: points.map((p) => ({
      x: Math.min(((p.at.getTime() - start) / span) * 100, 100),
      y: range === 0 ? 50 : ((max - p.price) / range) * 100,
      price: p.price,
      date: label(p.at),
      time: new Intl.DateTimeFormat("fa-IR", {
        timeZone: TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(p.at),
    })),
    startDate: label(first.at),
    startsToday: dayParts(first.at, true) === dayParts(now, true),
  };
}

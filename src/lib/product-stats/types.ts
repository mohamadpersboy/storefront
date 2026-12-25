export const STAT_RANGES = [7, 14, 30] as const;
export type StatRange = (typeof STAT_RANGES)[number];
export const DEFAULT_STAT_RANGE: StatRange = 14;

export interface StatCounts {
  /** در ردیف محصول: بازدید صفحه. در ردیف اندازه: دفعه‌های انتخاب آن اندازه. */
  views: number;
  favorites: number;
  cartAdds: number;
  /** تعداد عدد فروخته‌شده، نه تعداد سفارش. */
  purchases: number;
}

export interface SizeStatRow extends StatCounts {
  id: string;
  label: string;
  /** ویژگی‌های اندازه، مثل «شانه: ۱۲۰۰». */
  details: string | null;
  color: { name: string; hexCode: string } | null;
  /** `null` یعنی این اندازه دیگر در محصول نیست. */
  stock: number | null;
  isActive: boolean;
}

export interface ProductStatRow extends StatCounts {
  id: string;
  title: string;
  slug: string | null;
  imageUrl: string | null;
  status: "draft" | "published" | "archived" | "deleted";
  /** جمع موجودی اندازه‌های فعال. */
  stock: number;
  sizes: SizeStatRow[];
}

export interface ProductStatsReport {
  range: StatRange;
  from: Date;
  /** اولین لحظه‌ای که بازدید یا سبد ثبت شده است؛ `null` یعنی هنوز چیزی نیست. */
  recordedSince: Date | null;
  products: ProductStatRow[];
}

/** مقدار آدرس صفحه؛ هر چیز نامعتبر همان دو هفته است. */
export function parseStatRange(value: string | string[] | undefined): StatRange {
  return STAT_RANGES.find((range) => String(range) === value) ?? DEFAULT_STAT_RANGE;
}

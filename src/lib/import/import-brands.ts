import { Brand } from "@/models/Brand";
import { runInTransaction } from "@/lib/db/transaction";
import { brandNameKey, type BrandRow } from "./validate-brand-rows";

export interface BrandImportSummary {
  added: number;
  /** برندهای فایل که از قبل با همین نام یا اسلاگ بودند و دست نخوردند. */
  existing: string[];
}

/**
 * فقط برندهای تازه را به ترتیب فایل، بعد از آخرین برند فعلی، اضافه می‌کند.
 * برند موجود هرگز عوض نمی‌شود تا تصویر، ترتیب و وضعیتی که مدیر داده با
 * بارگذاری دوباره فایل از بین نرود.
 */
export async function importBrands(rows: BrandRow[]): Promise<BrandImportSummary> {
  return runInTransaction(async (session) => {
    const current = await Brand.find().select("name slug sortOrder").session(session).lean();
    const names = new Set(current.map((b) => brandNameKey(b.name)));
    const slugs = new Set(current.map((b) => b.slug));
    const isKnown = (row: BrandRow) => names.has(brandNameKey(row.name)) || slugs.has(row.slug);

    const firstSortOrder = Math.max(-1, ...current.map((b) => b.sortOrder ?? 0)) + 1;
    const fresh = rows
      .filter((row) => !isKnown(row))
      .map((row, i) => ({ ...row, sortOrder: firstSortOrder + i }));

    if (fresh.length > 0) {
      await Brand.insertMany(fresh, { session: session ?? undefined });
    }
    return { added: fresh.length, existing: rows.filter(isKnown).map((row) => row.name) };
  });
}

import { Color } from "@/models/Color";
import { runInTransaction } from "@/lib/db/transaction";
import { colorNameKey, type ColorRow } from "./validate-color-rows";

export interface ExistingColorNotice {
  name: string;
  currentHexCode: string;
  fileHexCode: string;
}

export interface ColorImportSummary {
  added: number;
  /** رنگ‌هایی که از قبل بودند و دست نخوردند. */
  existing: ExistingColorNotice[];
}

/**
 * فقط رنگ‌های تازه را اضافه می‌کند. رنگ هم‌نامِ موجود هرگز عوض نمی‌شود تا
 * ویرایش دستی و وضعیت غیرفعال مدیر با بارگذاری دوباره فایل از بین نرود.
 */
export async function importColors(rows: ColorRow[]): Promise<ColorImportSummary> {
  return runInTransaction(async (session) => {
    const current = await Color.find().select("name hexCode").session(session).lean();
    const currentByKey = new Map(current.map((c) => [colorNameKey(c.name), c]));

    const existing: ExistingColorNotice[] = [];
    const fresh: ColorRow[] = [];
    for (const row of rows) {
      const match = currentByKey.get(colorNameKey(row.name));
      if (match) {
        existing.push({
          name: match.name,
          currentHexCode: match.hexCode,
          fileHexCode: row.hexCode,
        });
      } else {
        fresh.push(row);
      }
    }

    if (fresh.length > 0) {
      await Color.insertMany(fresh, { session: session ?? undefined });
    }
    return { added: fresh.length, existing };
  });
}

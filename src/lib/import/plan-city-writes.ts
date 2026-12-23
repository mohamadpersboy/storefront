import { cityNameKey } from "@/lib/locations/city-name";

export interface ExistingCity {
  id: string;
  code: string;
  name: string;
  provinceId: string;
  isManual: boolean;
  nameLocked: boolean;
}

export type CityWrite =
  | { kind: "insert"; code: string; name: string; provinceId: string }
  /** `name: null` یعنی نام دستیِ ادمین حفظ شود. */
  | { kind: "update"; id: string; code: string; name: string | null; provinceId: string };

/**
 * تابع خالص: برای هر شهر فایل تصمیم می‌گیرد چه نوشته شود.
 * - کد موجود: به‌روزرسانی؛ نامِ دستی ویرایش‌شده دست نمی‌خورد.
 * - کد جدید ولی هم‌نام با شهر دستی همان استان: همان شهر دستی کد رسمی
 *   می‌گیرد تا در لیست مشتری دو بار دیده نشود.
 * - در غیر این صورت: شهر جدید.
 * وضعیت فعال/غیرفعال هرگز در Import تغییر نمی‌کند.
 */
export function planCityWrites(
  rows: { code: string; name: string; provinceId: string }[],
  existing: ExistingCity[],
): CityWrite[] {
  const byCode = new Map(existing.map((c) => [c.code, c]));
  const fileCodes = new Set(rows.map((r) => r.code));
  const manualByName = new Map(
    existing
      .filter((c) => c.isManual && !fileCodes.has(c.code))
      .map((c) => [`${c.provinceId}:${cityNameKey(c.name)}`, c]),
  );

  return rows.map((row) => {
    const current = byCode.get(row.code);
    if (current) {
      return {
        kind: "update",
        id: current.id,
        code: row.code,
        name: current.nameLocked ? null : row.name,
        provinceId: row.provinceId,
      };
    }

    const key = `${row.provinceId}:${cityNameKey(row.name)}`;
    const manual = manualByName.get(key);
    if (manual) {
      manualByName.delete(key);
      return { kind: "update", id: manual.id, code: row.code, name: null, provinceId: row.provinceId };
    }

    return { kind: "insert", ...row };
  });
}

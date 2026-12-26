import { normalizeCityName } from "@/lib/locations/city-name";
import { toEnglishDigits, toPersianDigits } from "@/lib/utils/format";
import type { NumberedRow } from "./parse-excel";
import { colorNameKey as nameKey, normalizeColorName as normalizeName } from "./validate-color-rows";
import type { RowError } from "./validate-province-city-rows";

const NAME_HEADERS = new Set(["نام برند", "نام", "برند", "name", "brand name", "brand"]);
const SLUG_HEADERS = new Set(["اسلاگ", "اسلاگ برند", "نامک", "slug"]);
const ACTIVE_HEADERS = new Set(["وضعیت", "فعال", "status", "active"]);
const HOMEPAGE_HEADERS = new Set(["نمایش در صفحه اصلی", "صفحه اصلی", "homepage", "show on homepage"]);

const YES = new Set(["بله", "بلی", "آری", "فعال", "yes", "true", "active", "1"]);
const NO = new Set(["خیر", "نه", "غیرفعال", "غیر فعال", "no", "false", "inactive", "0"]);

export interface BrandRow {
  name: string;
  slug: string;
  isActive: boolean;
  showOnHomepage: boolean;
}

export interface ValidatedBrandRows {
  /** false یعنی ستون نام یا ستون اسلاگ در فایل پیدا نشد. */
  hasColumns: boolean;
  brands: BrandRow[];
  errors: RowError[];
}

/** کلید تشخیص برند هم‌نام: فاصله، نیم‌فاصله، حروف عربی و بزرگی حروف بی‌اثر است. */
export const brandNameKey = nameKey;

/** حروف بزرگ و فاصله اصلاح می‌شود؛ نویسه غیرمجاز حدس زده نمی‌شود و `null` برمی‌گردد. */
export function parseSlugCell(value: unknown): string | null {
  const slug = toEnglishDigits(String(value ?? ""))
    .replace(/[\u200c\u200e\u200f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");
  return /^[a-z0-9-]+$/.test(slug) ? slug : null;
}

/** خانه بله/خیر؛ خالی یعنی مقدار پیش‌فرض و متن ناشناخته یعنی `null`. */
function parseYesNo(value: unknown, fallback: boolean): boolean | null {
  const text = normalizeCityName(toEnglishDigits(String(value ?? ""))).toLowerCase();
  if (text === "") return fallback;
  if (YES.has(text)) return true;
  return NO.has(text) ? false : null;
}

/**
 * تابع خالص: سطرهای خام Excel را به فهرست برند تمیز تبدیل می‌کند. سطر
 * نامعتبر یا تکراری با شماره واقعی سطر رد می‌شود و جلوی بقیه را نمی‌گیرد.
 */
export function validateBrandRows(rows: NumberedRow[]): ValidatedBrandRows {
  const headers = Object.keys(rows[0]?.data ?? {});
  const find = (accepted: Set<string>) =>
    headers.find((header) => accepted.has(normalizeCityName(header).toLowerCase()));
  const nameHeader = find(NAME_HEADERS);
  const slugHeader = find(SLUG_HEADERS);
  const activeHeader = find(ACTIVE_HEADERS);
  const homepageHeader = find(HOMEPAGE_HEADERS);
  if (!nameHeader || !slugHeader) return { hasColumns: false, brands: [], errors: [] };

  const brands: BrandRow[] = [];
  const errors: RowError[] = [];
  const rowByName = new Map<string, number>();
  const rowBySlug = new Map<string, number>();

  for (const { row, data } of rows) {
    const reject = (message: string) => errors.push({ row, message });

    const name = normalizeName(String(data[nameHeader] ?? ""));
    if (name.length < 2) {
      reject("نام برند باید حداقل ۲ حرف باشد");
      continue;
    }
    const slug = parseSlugCell(data[slugHeader]);
    if (!slug) {
      reject(`اسلاگ برند «${name}» معتبر نیست؛ فقط حروف انگلیسی، عدد و خط تیره، مثل kashan`);
      continue;
    }
    const isActive = parseYesNo(activeHeader && data[activeHeader], true);
    if (isActive === null) {
      reject(`وضعیت برند «${name}» باید «فعال» یا «غیرفعال» باشد`);
      continue;
    }
    const showOnHomepage = parseYesNo(homepageHeader && data[homepageHeader], false);
    if (showOnHomepage === null) {
      reject(`نمایش در صفحه اصلی برای برند «${name}» باید «بله» یا «خیر» باشد`);
      continue;
    }

    const sameName = rowByName.get(brandNameKey(name));
    const sameSlug = rowBySlug.get(slug);
    if (sameName !== undefined || sameSlug !== undefined) {
      reject(
        sameName !== undefined
          ? `برند «${name}» در سطر ${toPersianDigits(sameName)} همین فایل هم آمده است`
          : `اسلاگ «${slug}» در سطر ${toPersianDigits(sameSlug!)} همین فایل هم آمده است`,
      );
      continue;
    }
    rowByName.set(brandNameKey(name), row);
    rowBySlug.set(slug, row);
    brands.push({ name, slug, isActive, showOnHomepage });
  }

  return { hasColumns: true, brands, errors };
}

import { cityNameKey, normalizeCityName } from "@/lib/locations/city-name";
import { toEnglishDigits, toPersianDigits } from "@/lib/utils/format";
import type { NumberedRow } from "./parse-excel";
import type { RowError } from "./validate-province-city-rows";

const NAME_HEADERS = new Set(["نام رنگ", "نام", "رنگ", "name", "color name", "color"]);
const CODE_HEADERS = new Set(["کد رنگ", "کد", "hex", "hex code", "hexcode", "color code", "code"]);

export interface ColorRow {
  name: string;
  hexCode: string;
}

export interface ValidatedColorRows {
  /** false یعنی ستون نام یا ستون کد در فایل پیدا نشد. */
  hasColumns: boolean;
  colors: ColorRow[];
  errors: RowError[];
}

/** حروف عربی و فاصله اضافه درست می‌شود؛ نیم‌فاصله («سرمه‌ای») در نام می‌ماند. */
export function normalizeColorName(name: string): string {
  return name.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim();
}

/** همان قاعده نام شهر: فاصله، نیم‌فاصله و حروف عربی نباید رنگ تکراری بسازند. */
export const colorNameKey = (name: string) => cityNameKey(name).toLowerCase();

/**
 * کد رنگ یک خانه Excel را به `#RRGGBB` تبدیل می‌کند، یا `null`.
 *
 * Excel کد بدون # را گاهی عدد می‌کند و صفرهای اول را می‌اندازد. فقط عددهای
 * بی‌ابهام پذیرفته می‌شوند: شش‌رقمی، و 0 که همان 000000 است.
 */
export function parseHexCell(value: unknown): string | null {
  if (typeof value === "number") {
    if (value === 0) return "#000000";
    return Number.isInteger(value) && /^\d{6}$/.test(String(value)) ? `#${value}` : null;
  }
  const match = toEnglishDigits(String(value ?? ""))
    .replace(/[\s\u200c\u200e\u200f]/g, "")
    .match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;
  const hex = match[1].length === 3 ? match[1].replace(/./g, "$&$&") : match[1];
  return `#${hex.toUpperCase()}`;
}

function findHeader(rows: NumberedRow[], accepted: Set<string>): string | undefined {
  return Object.keys(rows[0]?.data ?? {}).find((header) =>
    accepted.has(normalizeCityName(header).toLowerCase()),
  );
}

/**
 * تابع خالص: سطرهای خام Excel را به فهرست رنگ تمیز تبدیل می‌کند. سطر
 * نامعتبر یا تکراری با شماره واقعی سطر رد می‌شود و جلوی بقیه را نمی‌گیرد.
 */
export function validateColorRows(rows: NumberedRow[]): ValidatedColorRows {
  const nameHeader = findHeader(rows, NAME_HEADERS);
  const codeHeader = findHeader(rows, CODE_HEADERS);
  if (!nameHeader || !codeHeader) return { hasColumns: false, colors: [], errors: [] };

  const colors: ColorRow[] = [];
  const errors: RowError[] = [];
  const firstRowByKey = new Map<string, number>();

  for (const { row, data } of rows) {
    const name = normalizeColorName(String(data[nameHeader] ?? ""));
    if (name.length < 2) {
      errors.push({ row, message: "نام رنگ باید حداقل ۲ حرف باشد" });
      continue;
    }
    const hexCode = parseHexCell(data[codeHeader]);
    if (!hexCode) {
      errors.push({ row, message: `کد رنگ «${name}» معتبر نیست؛ مثل ‎#B33A3A بنویسید` });
      continue;
    }
    const key = colorNameKey(name);
    const firstRow = firstRowByKey.get(key);
    if (firstRow !== undefined) {
      errors.push({ row, message: `رنگ «${name}» در سطر ${toPersianDigits(firstRow)} همین فایل هم آمده است` });
      continue;
    }
    firstRowByKey.set(key, row);
    colors.push({ name, hexCode });
  }

  return { hasColumns: true, colors, errors };
}

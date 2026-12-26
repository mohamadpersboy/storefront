import ExcelJS from "exceljs";

/** Header names that must never become object keys (prototype pollution). */
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Cell value -> plain value (string | number | boolean | Date | ""). */
function cellToPlain(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return "";
  if (typeof value !== "object" || value instanceof Date) return value;
  if ("result" in value) return cellToPlain(value.result as ExcelJS.CellValue); // formula
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  if ("text" in value) return String(value.text); // hyperlink
  if ("error" in value) return "";
  return "";
}

/**
 * فایل Excel (xlsx) آپلودشده را به آرایه‌ای از Object (هر سطر = یک Object با
 * کلید ستون Header) تبدیل می‌کند. لایه نازک و صرفاً I/O — منطق
 * Validation در `validate-province-city-rows.ts` (تابع خالص) است.
 *
 * فقط فرمت xlsx پشتیبانی می‌شود. فرمت قدیمی xls نه (بسته `xlsx` به‌خاطر
 * آسیب‌پذیری‌های شناخته‌شده حذف شد). فایل نامعتبر Error پرتاب می‌کند.
 */
export async function parseExcelToRows(buffer: Buffer): Promise<Record<string, unknown>[]> {
  return (await parseExcelToNumberedRows(buffer)).map((row) => row.data);
}

export interface NumberedRow {
  /** شماره واقعی سطر در فایل Excel (سطرهای خالی هم شمرده می‌شوند). */
  row: number;
  data: Record<string, unknown>;
}

/** همان خواندن فایل، همراه شماره واقعی هر سطر برای پیام خطا. */
export async function parseExcelToNumberedRows(buffer: Buffer): Promise<NumberedRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount === 0) return [];

  // Header = first row. Duplicate names get a numeric suffix (name, name_1, ...).
  const headers: (string | null)[] = [];
  const seen = new Map<string, number>();
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
    const name = String(cellToPlain(cell.value)).trim();
    if (!name || FORBIDDEN_KEYS.has(name)) {
      headers[col] = null;
      return;
    }
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    headers[col] = count === 0 ? name : `${name}_${count}`;
  });

  const rows: NumberedRow[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row: Record<string, unknown> = {};
    let hasData = false;
    headers.forEach((name, col) => {
      if (!name) return;
      const value = cellToPlain(sheet.getRow(r).getCell(col).value);
      row[name] = value;
      if (value !== "") hasData = true;
    });
    if (hasData) rows.push({ row: r, data: row });
  }
  return rows;
}

import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseExcelToNumberedRows } from "./parse-excel";
import { parseHexCell, validateColorRows } from "./validate-color-rows";

const rows = (...data: Record<string, unknown>[]) => data.map((d, i) => ({ row: i + 2, data: d }));

describe("parseHexCell", () => {
  it.each([
    ["#b33a3a", "#B33A3A"],
    ["B33A3A", "#B33A3A"],
    [" #۱۲۳۴۵۶ ", "#123456"],
    ["#fa0", "#FFAA00"],
    [112233, "#112233"],
    [0, "#000000"],
  ])("reads %s", (input, expected) => expect(parseHexCell(input)).toBe(expected));

  // عددی که Excel صفر اولش را انداخته مبهم است؛ حدس زده نمی‌شود.
  it.each(["", null, "قرمز", "#12", "#GG0000", 1122, 1e10, -123456, 12345.6])("rejects %s", (input) =>
    expect(parseHexCell(input)).toBeNull(),
  );
});

describe("validateColorRows", () => {
  it("accepts Persian and English headers in any column order", () => {
    expect(validateColorRows(rows({ "کد رنگ": "#ffffff", "نام رنگ": "سفید" })).colors).toEqual([
      { name: "سفید", hexCode: "#FFFFFF" },
    ]);
    expect(validateColorRows(rows({ Name: "Red", Hex: "ff0000" })).colors).toEqual([
      { name: "Red", hexCode: "#FF0000" },
    ]);
  });

  it("reports missing columns", () => {
    expect(validateColorRows(rows({ "نام رنگ": "سفید" })).hasColumns).toBe(false);
  });

  it("rejects bad and duplicate rows but keeps the valid ones", () => {
    const result = validateColorRows(
      rows(
        { نام: "سرمه‌ای", کد: "#1B2A4E" },
        { نام: "سرمه اي", کد: "#000000" },
        { نام: "", کد: "#000000" },
        { نام: "کرم", کد: "کرم" },
        { نام: "بژ", کد: "#D9C3A0" },
      ),
    );
    expect(result.colors.map((c) => c.hexCode)).toEqual(["#1B2A4E", "#D9C3A0"]);
    expect(result.errors.map((e) => e.row)).toEqual([3, 4, 5]);
  });

  it("reports the real Excel row number after blank rows", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("s");
    [["نام رنگ", "کد رنگ"], ["کرم", "#F3E5C8"], [], [], ["بژ", "?"]].forEach((r) => ws.addRow(r));
    const parsed = await parseExcelToNumberedRows(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(validateColorRows(parsed).errors[0].row).toBe(5);
  });

  it("accepts the downloadable sample file completely", async () => {
    const result = validateColorRows(
      await parseExcelToNumberedRows(readFileSync("public/samples/colors-sample.xlsx")),
    );
    expect(result.errors).toEqual([]);
    expect(result.colors).toHaveLength(8);
  });
});

import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { parseExcelToRows } from "./parse-excel";

async function makeXlsx(rows: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("parseExcelToRows", () => {
  it("maps header row to object keys and keeps numbers", async () => {
    const buf = await makeXlsx([
      ["province", "city", "code"],
      ["تهران", "تهران", 21],
      ["البرز", "کرج", 26],
    ]);
    expect(await parseExcelToRows(buf)).toEqual([
      { province: "تهران", city: "تهران", code: 21 },
      { province: "البرز", city: "کرج", code: 26 },
    ]);
  });

  it("skips blank rows and fills empty cells with empty string", async () => {
    const buf = await makeXlsx([["a", "b"], ["x", null], [null, null], ["y", "z"]]);
    expect(await parseExcelToRows(buf)).toEqual([
      { a: "x", b: "" },
      { a: "y", b: "z" },
    ]);
  });

  it("never creates prototype-polluting keys from headers", async () => {
    const buf = await makeXlsx([["__proto__", "constructor", "ok"], ["p", "c", "v"]]);
    const [row] = await parseExcelToRows(buf);
    expect(row).toEqual({ ok: "v" });
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).p).toBeUndefined();
  });

  it("suffixes duplicate headers", async () => {
    const buf = await makeXlsx([["n", "n"], ["1", "2"]]);
    expect(await parseExcelToRows(buf)).toEqual([{ n: "1", n_1: "2" }]);
  });

  it("returns [] for a workbook with no data rows", async () => {
    const buf = await makeXlsx([["only", "header"]]);
    expect(await parseExcelToRows(buf)).toEqual([]);
  });

  it("throws on a non-Excel buffer", async () => {
    await expect(parseExcelToRows(Buffer.from("not an excel file"))).rejects.toThrow();
  });
});

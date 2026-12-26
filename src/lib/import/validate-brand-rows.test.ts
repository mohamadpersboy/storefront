import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseExcelToNumberedRows } from "./parse-excel";
import { parseSlugCell, validateBrandRows } from "./validate-brand-rows";

const rows = (...data: Record<string, unknown>[]) => data.map((d, i) => ({ row: i + 2, data: d }));

describe("parseSlugCell", () => {
  it.each([
    ["kashan", "kashan"],
    [" Farrahi Carpet ", "farrahi-carpet"],
    ["brand-۱۲", "brand-12"],
    [1200, "1200"],
  ])("reads %s", (input, expected) => expect(parseSlugCell(input)).toBe(expected));

  it.each(["", null, undefined, "کاشان", "a_b", "a/b"])("rejects %s", (input) =>
    expect(parseSlugCell(input)).toBeNull(),
  );
});

describe("validateBrandRows", () => {
  it("needs only name and slug; status and homepage are optional", () => {
    expect(validateBrandRows(rows({ "نام برند": "کاشان", اسلاگ: "kashan" })).brands).toEqual([
      { name: "کاشان", slug: "kashan", isActive: true, showOnHomepage: false },
    ]);
    expect(validateBrandRows(rows({ Slug: "x1", Name: "Brand X" })).brands).toHaveLength(1);
    expect(validateBrandRows(rows({ "نام برند": "کاشان" })).hasColumns).toBe(false);
  });

  it("reads status and homepage columns and rejects unknown text", () => {
    const row = (وضعیت: unknown, home: unknown, slug: string) => ({
      نام: `برند ${slug}`,
      اسلاگ: slug,
      وضعیت,
      "نمایش در صفحه اصلی": home,
    });
    const result = validateBrandRows(
      rows(row("غیر\u200cفعال", "بله", "a"), row("", "", "b"), row("شاید", "بله", "c"), row("فعال", "؟", "d")),
    );
    expect(result.brands.map((b) => [b.slug, b.isActive, b.showOnHomepage])).toEqual([
      ["a", false, true],
      ["b", true, false],
    ]);
    expect(result.errors.map((e) => e.row)).toEqual([4, 5]);
  });

  it("rejects bad and duplicate rows but keeps the valid ones", () => {
    const result = validateBrandRows(
      rows(
        { نام: "فرش کاشان", اسلاگ: "kashan" },
        { نام: "فرش كاشان", اسلاگ: "kashan-2" },
        { نام: "دیگر", اسلاگ: "KASHAN" },
        { نام: "", اسلاگ: "x" },
        { نام: "یزد", اسلاگ: "یزد" },
        { نام: "مشهد", اسلاگ: "mashhad" },
      ),
    );
    expect(result.brands.map((b) => b.slug)).toEqual(["kashan", "mashhad"]);
    expect(result.errors.map((e) => e.row)).toEqual([3, 4, 5, 6]);
  });

  it("accepts the downloadable sample file completely", async () => {
    const result = validateBrandRows(
      await parseExcelToNumberedRows(readFileSync("public/samples/brands-sample.xlsx")),
    );
    expect(result.errors).toEqual([]);
    expect(result.brands).toHaveLength(3);
  });
});

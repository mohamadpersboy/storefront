import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Phase 5.1 / D4 — اثبات ایستا: هیچ مسیر نوشتن یا اقدام مالی در نمای «نیازمند بررسی دستی» نیست.
 * (آزمون رفتاری هم در `manual-review.test.ts` است: Fake Store هر نوشتن را ثبت و رد می‌کند.)
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
/** بدون کامنت: کامنت‌ها عمداً می‌گویند چه کارهایی «نیست»؛ فقط کد و متن نمایشی سنجیده می‌شود. */
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const SERVER_FILES = [
  "src/lib/reconciliation/manual-review.ts",
  "src/lib/validations/manual-review.ts",
  "src/app/api/v1/reconciliation/manual-review/route.ts",
];
const UI_FILES = [
  "src/components/reconciliation/manual-review-list.tsx",
  "src/app/(dashboard)/dashboard/manual-review/page.tsx",
];

const WRITE_API =
  /\b(updateOne|updateMany|findOneAndUpdate|findByIdAndUpdate|replaceOne|findOneAndReplace|deleteOne|deleteMany|findOneAndDelete|findByIdAndDelete|bulkWrite|insertMany|runInTransaction)\b|\.save\s*\(|\.create\s*\(|\$set\b|\$inc\b|\$push\b|\$unset\b|\$pull\b/;
const MONEY_MODULES = /@\/lib\/(wallet|payment)\//;

describe("D4 — فقط‌خواندنی (ایستا)", () => {
  it.each(SERVER_FILES)("1: %s هیچ API نوشتن در دیتابیس ندارد", (f) => {
    expect(read(f)).not.toMatch(WRITE_API);
  });

  it.each([...SERVER_FILES, ...UI_FILES])("2: %s هیچ ماژول عملیات مالی (کیف پول/پرداخت) وارد نمی‌کند", (f) => {
    expect(read(f)).not.toMatch(MONEY_MODULES);
  });

  it("3: Route فقط GET دارد و هیچ متد دیگری export نمی‌شود", () => {
    const src = read("src/app/api/v1/reconciliation/manual-review/route.ts");
    expect(src.match(/export\s+(async\s+)?function\s+\w+/g)).toEqual(["export async function GET"]);
    expect(src).not.toMatch(/export\s+const\s+(POST|PUT|PATCH|DELETE)/);
  });

  it("4: کامپوننت UI فقط یک fetch دارد، بدون method (یعنی GET)، بدون confirm/alert و بدون form", () => {
    const src = read("src/components/reconciliation/manual-review-list.tsx");
    expect(src.match(/fetch\(/g)).toHaveLength(1);
    expect(src).not.toMatch(/method\s*:/);
    expect(src).not.toMatch(/\b(POST|PUT|PATCH|DELETE)\b/);
    expect(src).not.toMatch(/\b(confirm|alert)\s*\(/);
    expect(src).not.toMatch(/<form\b/);
    expect(src).not.toMatch(/\bbody\s*:/);
  });

  it("5: متن‌های دکمه UI فقط «قبلی/بعدی» هستند (هیچ دکمه اقدام مالی)", () => {
    const src = code("src/components/reconciliation/manual-review-list.tsx");
    const labels = [...src.matchAll(/([^<>\n]+)\n\s*<\/Button>/g)].map((m) => m[1].trim());
    expect(labels.sort()).toEqual(["بعدی", "قبلی"]);
    expect(src).not.toMatch(/تأیید عملیات|استرداد|حذف|اجرای مجدد|تغییر وضعیت/);
  });

  it("6: صفحه داشبورد و ورودی منو وجود دارند", () => {
    expect(read("src/lib/constants/dashboard-nav.ts")).toContain("/dashboard/manual-review");
    expect(read("src/app/(dashboard)/dashboard/manual-review/page.tsx")).toContain("ManualReviewList");
  });
});

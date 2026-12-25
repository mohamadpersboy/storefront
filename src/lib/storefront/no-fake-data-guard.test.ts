import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * FIX-001: صفحه محصول «تغییرات قیمت» را با عدد ساختگی به مشتری نشان
 * می‌داد. این Guard ورود دوباره داده ساختگی به Storefront را رد می‌کند.
 * نمودار FIX-022 مجاز است چون فقط از `src/lib/price-history` می‌خواند.
 */
const ROOTS = ["src/app/(storefront)", "src/components/storefront", "src/lib/storefront", "src/lib/price-history"];
const FORBIDDEN = /mock|fake|Math\.random/i;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return walk(p);
    return /\.(tsx|ts)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("storefront fake data guard (FIX-001)", () => {
  it("has no mock or random data in customer-facing code", () => {
    const offenders = ROOTS.flatMap(walk).flatMap((file) =>
      stripComments(readFileSync(file, "utf8"))
        .split("\n")
        .flatMap((line, i) => (FORBIDDEN.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps dashboard mock data deleted (FIX-002)", () => {
    expect(existsSync("src/lib/mock")).toBe(false);
  });

  it("keeps the removed fake price chart files deleted", () => {
    expect(existsSync("src/lib/storefront/get-price-history.ts")).toBe(false);
    expect(existsSync("src/components/storefront/product-price-chart-button.tsx")).toBe(false);
  });
});

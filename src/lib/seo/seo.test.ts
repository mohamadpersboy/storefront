import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildProductMetadata } from "./product-metadata";
import { PRIVATE_PATH_PREFIXES, PUBLIC_STATIC_PATHS, publicPageMetadata, SITE_URL, toMetaDescription } from "./site";

afterEach(() => vi.unstubAllEnvs());

const product = {
  slug: "farsh-1200",
  title: "فرش ۱۲۰۰ شانه",
  description: "توضیح\n\nمحصول",
  seo: { title: null, description: null },
  images: [{ url: "https://media.saghatchi.ir/p/1.webp" }],
};

/** مسیر همه صفحه‌ها از روی پوشه `src/app` (بدون Route Group). */
function pagePaths(): string[] {
  return readdirSync("src/app", { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith("page.tsx"))
    .map((file) => `/${file.replace(/\\/g, "/").replace(/page\.tsx$/, "").replace(/\([^)]+\)\//g, "")}`)
    .map((path) => (path === "/" ? path : path.replace(/\/$/, "")));
}

const isPrivate = (path: string) => PRIVATE_PATH_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

describe("آدرس‌های گوگل (FIX-003)", () => {
  it.each(["https://staging.saghatchi.ir", "http://localhost:3000", "https://build.example.invalid"])(
    "آدرس محیط (%s) در هیچ خروجی دیده نمی‌شود",
    async (appUrl) => {
      vi.stubEnv("NEXT_PUBLIC_APP_URL", appUrl);
      vi.resetModules();
      const robots = (await import("@/app/robots")).default();
      const page = (await import("./site")).publicPageMetadata({ title: "ع", description: "ت", path: "/about" });
      const output = JSON.stringify([robots, page]);
      expect(robots.sitemap).toBe("https://saghatchi.ir/sitemap.xml");
      expect(page.alternates?.canonical).toBe("https://saghatchi.ir/about");
      expect(output.match(/https?:\/\/[^/"]+/g)!.every((origin) => origin === "https://saghatchi.ir")).toBe(true);
    },
  );

  it("کد سئو آدرس را از متغیر محیط نمی‌خواند", () => {
    for (const file of ["src/lib/seo/site.ts", "src/lib/seo/product-metadata.ts", "src/app/robots.ts", "src/app/sitemap.ts", "src/app/layout.tsx"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/process\.env|config\/env/);
    }
  });

  it("هر صفحه سایت یا عمومی است یا noindex؛ هیچ صفحه‌ای جا نمانده", () => {
    const unclassified = pagePaths().filter(
      (path) =>
        !isPrivate(path) &&
        !(PUBLIC_STATIC_PATHS as readonly string[]).includes(path) &&
        !["/products/[slug]", "/categories/[slug]"].includes(path),
    );
    expect(unclassified).toEqual([]);
    expect(PUBLIC_STATIC_PATHS.some(isPrivate)).toBe(false);
  });

  it("next.config برای همه بخش‌های خصوصی noindex می‌فرستد و برای صفحه عمومی نه", async () => {
    const { default: config } = await import("../../../next.config");
    const noindex = (await config.headers!())
      .filter((rule) => rule.headers.some((h) => h.key === "X-Robots-Tag" && h.value.includes("noindex")))
      .map((rule) => rule.source);
    expect(noindex).toEqual(PRIVATE_PATH_PREFIXES.map((p) => `${p}/:path*`));
  });
});

describe("عنوان و توضیح صفحه محصول (FIX-003)", () => {
  it("عنوان، توضیح و تصویر خود محصول", () => {
    const meta = buildProductMetadata(product);
    expect(meta.title).toBe("فرش ۱۲۰۰ شانه");
    expect(meta.description).toBe("توضیح محصول");
    expect(meta.openGraph?.images).toEqual(["https://media.saghatchi.ir/p/1.webp"]);
    expect(meta.alternates?.canonical).toBe(`${SITE_URL}/products/farsh-1200`);
  });

  it("متن اختصاصی گوگل مقدم است؛ محصول بدون توضیح و تصویر هم متن دارد", () => {
    expect(buildProductMetadata({ ...product, seo: { title: "عنوان گوگل", description: "توضیح گوگل" } })).toMatchObject({
      title: "عنوان گوگل", description: "توضیح گوگل",
    });
    const bare = buildProductMetadata({ ...product, description: null, images: [] });
    expect(bare.description).toContain("فرش ۱۲۰۰ شانه");
    expect(bare.openGraph?.images).toEqual([`${SITE_URL}/icons/icon-512.png`]);
  });

  it("توضیح بلند کوتاه می‌شود و کلمه نصفه نمی‌ماند", () => {
    const result = toMetaDescription("فرش زیبا ".repeat(60));
    expect(result.length).toBeLessThanOrEqual(160);
    expect(result).toMatch(/(فرش|زیبا)…$/);
    expect(publicPageMetadata({ title: "x", description: "کوتاه", path: "/" }).alternates?.canonical).toBe(SITE_URL);
  });
});

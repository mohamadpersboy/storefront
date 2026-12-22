import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";

/**
 * Phase 5 (امنیت) — هدرهای امنیتی پایه روی همه مسیرها.
 * HSTS و CSP عمداً اینجا نیستند: HSTS همراه HTTPS در Nginx (فاز ۹) و CSP اول
 * Report-Only و تست‌شده با Next/نقشه (فاز ۹/۱۲).
 */
async function headersFor(source: string) {
  const rules = await nextConfig.headers!();
  const map = new Map<string, string>();
  for (const r of rules) {
    if (r.source === source) for (const h of r.headers) map.set(h.key, h.value);
  }
  return map;
}

describe("security headers (next.config)", () => {
  it("derives the Next image allowlist from MEDIA_PUBLIC_BASE_URL", () => {
    const hostname = new URL(process.env.MEDIA_PUBLIC_BASE_URL!).hostname;
    expect(nextConfig.images?.remotePatterns).toContainEqual({ protocol: "https", hostname });
  });
  it("1: هدرهای پایه روی همه مسیرها (REPRO)", async () => {
    const h = await headersFor("/:path*");
    expect(h.get("X-Content-Type-Options")).toBe("nosniff");
    expect(h.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(h.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(h.get("Permissions-Policy")).toContain("camera=()");
    expect(h.get("Permissions-Policy")).toContain("microphone=()");
  });

  it("2: هدر Cache-Control مخصوص sw.js حفظ شده", async () => {
    const h = await headersFor("/sw.js");
    expect(h.get("Cache-Control")).toBe("no-cache");
  });

  it("3: HSTS در App تنظیم نمی‌شود (در Nginx با HTTPS)", async () => {
    const h = await headersFor("/:path*");
    expect(h.has("Strict-Transport-Security")).toBe(false);
  });
});

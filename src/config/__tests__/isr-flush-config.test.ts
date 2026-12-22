import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * F1 (فاز ۹) — کنترل isrFlushToDisk فقط با ISR_FLUSH_TO_DISK=0 در زمان Build.
 * بدون متغیر، پیکربندی باید دقیقاً مثل قبل بماند (هیچ کلید experimental نباشد).
 */
async function loadConfig() {
  vi.resetModules();
  return (await import("../../../next.config")).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("next.config isrFlushToDisk (Staging read-only image)", () => {
  it("1: بدون متغیر، کلید experimental اصلاً وجود ندارد (Production بدون تغییر)", async () => {
    vi.stubEnv("ISR_FLUSH_TO_DISK", "");
    const cfg = await loadConfig();
    expect(cfg.experimental).toBeUndefined();
  });

  it("2: با ISR_FLUSH_TO_DISK=0، isrFlushToDisk برابر false است", async () => {
    vi.stubEnv("ISR_FLUSH_TO_DISK", "0");
    const cfg = await loadConfig();
    expect(cfg.experimental?.isrFlushToDisk).toBe(false);
  });

  it("3: مقدار نامعتبر (مثلاً true یا 2) چیزی را عوض نمی‌کند", async () => {
    for (const v of ["true", "2", "yes"]) {
      vi.stubEnv("ISR_FLUSH_TO_DISK", v);
      const cfg = await loadConfig();
      expect(cfg.experimental).toBeUndefined();
    }
  });

  it("5: با ISR_FLUSH_TO_DISK=1، isrFlushToDisk صریحاً true است (Phase 9.7)", async () => {
    vi.stubEnv("ISR_FLUSH_TO_DISK", "1");
    const cfg = await loadConfig();
    expect(cfg.experimental?.isrFlushToDisk).toBe(true);
  });

  it("6: تنظیم isr1 روی output و images اثر نمی‌گذارد و فقط یک کلید experimental دارد", async () => {
    vi.stubEnv("ISR_FLUSH_TO_DISK", "1");
    vi.stubEnv("DOCKER_BUILD", "1");
    const cfg = await loadConfig();
    expect(cfg.output).toBe("standalone");
    expect(cfg.images?.remotePatterns?.[0]).toMatchObject({ hostname: new URL(process.env.MEDIA_PUBLIC_BASE_URL ?? "https://media.saghatchi.ir").hostname });
    expect(Object.keys(cfg.experimental ?? {})).toEqual(["isrFlushToDisk"]);
  });

  it("4: تنظیم Staging روی output و images اثر نمی‌گذارد", async () => {
    vi.stubEnv("ISR_FLUSH_TO_DISK", "0");
    vi.stubEnv("DOCKER_BUILD", "1");
    const cfg = await loadConfig();
    expect(cfg.output).toBe("standalone");
    expect(cfg.images?.remotePatterns?.[0]).toMatchObject({ hostname: new URL(process.env.MEDIA_PUBLIC_BASE_URL ?? "https://media.saghatchi.ir").hostname });
  });
});

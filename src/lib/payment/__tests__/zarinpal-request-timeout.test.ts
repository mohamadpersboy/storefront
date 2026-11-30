import { afterEach, describe, expect, it, vi } from "vitest";
import { requestZarinpalPayment, REQUEST_TIMEOUT_MS } from "@/lib/payment/zarinpal";
import { PAYMENT_INITIATION_CLAIM_TTL_MS } from "@/lib/payment/initiate-order-payment";

/**
 * Phase 5 — درخواست ساخت پرداخت زرین‌پال باید سقف انتظار داشته باشد، و این سقف
 * باید کمتر از عمر Claim شروع پرداخت باشد؛ وگرنه Claim کهنه‌شده می‌تواند توسط
 * درخواست دوم تصاحب شود در حالی که اولی هنوز Payment نساخته (استرداد اشتباه کسر کیف پول).
 */
afterEach(() => vi.unstubAllGlobals());

describe("requestZarinpalPayment — Timeout", () => {
  it("1: fetch با AbortSignal صدا زده می‌شود (REPRO)", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: { code: 100, authority: "A00000000000000000000000000000000001" } }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    await requestZarinpalPayment({ amount: 1000, description: "x", callbackUrl: "https://example.com/cb" });
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("2: سقف انتظار از عمر Claim شروع پرداخت خیلی کوتاه‌تر است", () => {
    expect(REQUEST_TIMEOUT_MS).toBeGreaterThan(0);
    expect(REQUEST_TIMEOUT_MS * 4).toBeLessThanOrEqual(PAYMENT_INITIATION_CLAIM_TTL_MS);
  });

  it("3: Abort ← نتیجه خطای موقت (code 0)، نه استثنا و نه موفقیت", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
    });
    const r = await requestZarinpalPayment({ amount: 1000, description: "x", callbackUrl: "https://example.com/cb" });
    expect("authority" in r).toBe(false);
    expect((r as { code: number }).code).toBe(0);
  });
});

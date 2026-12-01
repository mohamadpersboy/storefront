/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 5 (امنیت) — شمارنده تلاش نادرست OTP باید اتمیک باشد. با `attempts += 1` + `save()`
 * (خواندن-تغییر-نوشتن) درخواست‌های موازی همگی «attempts = 0» می‌بینند و سقف تلاش دور زده
 * می‌شود؛ با کد کوتاه این یعنی امکان Brute-force ورود (طول فعلی ۶ رقم).
 * Fake Store: منطق را اثبات می‌کند، نه رفتار واقعی Mongo (NOT VERIFIED تا Integration).
 */
const { MAX, store, tick, state } = vi.hoisted(() => ({
  MAX: 5,
  store: {
    _id: "o1",
    phoneNumber: "09120000000",
    codeHash: "123456",
    attempts: 0,
    consumedAt: null as Date | null,
    expiresAt: new Date(Date.now() + 120_000),
  },
  tick: () => new Promise((r) => setTimeout(r, 0)),
  state: { hashChecks: 0 },
}));

vi.mock("@/lib/auth/otp", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/otp")>("@/lib/auth/otp").catch(() => ({}) as any);
  return {
    ...actual,
    OTP_EXPIRY_SECONDS: 120,
    OTP_RESEND_COOLDOWN_SECONDS: 60,
    OTP_MAX_ATTEMPTS: MAX,
    generateOtpCode: () => "123456",
    hashOtpCode: (_p: string, c: string) => c,
    verifyOtpHash: (_p: string, code: string, hash: string) => {
      state.hashChecks += 1;
      return code === hash;
    },
  };
});
vi.mock("@/lib/sms/send-otp-sms", () => ({ sendOtpSms: async () => undefined }));

vi.mock("@/models/Otp", () => {
  const query = (get: () => any) => {
    const o: any = {
      sort: () => o,
      lean: async () => { await tick(); return get(); },
      then: (res: any, rej: any) => (async () => { await tick(); return get(); })().then(res, rej),
    };
    return o;
  };
  return {
    Otp: {
      // مسیر قدیمی: سند Hydrated با save() (خواندن-تغییر-نوشتن)
      findOne: () =>
        query(() => {
          if (store.consumedAt !== null || store.expiresAt <= new Date()) return null;
          const copy: any = { ...store };
          copy.save = async () => {
            await tick();
            store.attempts = copy.attempts;
            store.consumedAt = copy.consumedAt;
          };
          return copy;
        }),
      // مسیر جدید: بروزرسانی اتمیک شرطی
      findOneAndUpdate: (f: any, u: any) =>
        query(() => {
          if (f._id !== store._id) return null;
          if (f.consumedAt === null && store.consumedAt !== null) return null;
          if (f.attempts?.$lt !== undefined && !(store.attempts < f.attempts.$lt)) return null;
          if (u.$inc?.attempts) store.attempts += u.$inc.attempts;
          return { ...store };
        }),
      updateOne: async (f: any, u: any) => {
        await tick();
        if (f._id !== store._id || (f.consumedAt === null && store.consumedAt !== null)) return { modifiedCount: 0 };
        if (u.$set?.consumedAt) store.consumedAt = u.$set.consumedAt;
        return { modifiedCount: 1 };
      },
    },
  };
});

import { consumeOtp, OtpVerificationError } from "@/lib/auth/otp-flow";

const PHONE = "09120000000";
beforeEach(() => {
  store.attempts = 0;
  store.consumedAt = null;
  store.expiresAt = new Date(Date.now() + 120_000);
  state.hashChecks = 0;
});

describe("consumeOtp — تلاش‌های هم‌زمان", () => {
  it("1: ۲۰ تلاش موازی با کد غلط ← حداکثر ۵ بررسی واقعی (REPRO)", async () => {
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => consumeOtp(PHONE, String(200000 + i))));
    const incorrect = results.filter((r) => r.status === "rejected" && (r.reason as OtpVerificationError).status === 400).length;
    const throttled = results.filter((r) => r.status === "rejected" && (r.reason as OtpVerificationError).status === 429).length;
    expect(state.hashChecks).toBeLessThanOrEqual(MAX);
    expect(incorrect).toBeLessThanOrEqual(MAX);
    expect(throttled).toBeGreaterThanOrEqual(20 - MAX);
    expect(store.consumedAt).toBeNull();
  });

  it("2: کد درست بعد از ۵ تلاش غلط هم رد می‌شود (۴۲۹)", async () => {
    for (let i = 0; i < MAX; i++) await consumeOtp(PHONE, "000000").catch(() => undefined);
    await expect(consumeOtp(PHONE, "123456")).rejects.toMatchObject({ status: 429 });
    expect(store.consumedAt).toBeNull();
  });

  it("3: کد درست در تلاش اول پذیرفته و مصرف می‌شود", async () => {
    await expect(consumeOtp(PHONE, "123456")).resolves.toBeUndefined();
    expect(store.consumedAt).not.toBeNull();
  });

  it("4: دو تأیید هم‌زمان با کد درست ← فقط یکی موفق می‌شود", async () => {
    const results = await Promise.allSettled([consumeOtp(PHONE, "123456"), consumeOtp(PHONE, "123456")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("5: کد غلط ← ۴۰۰ و شمارنده یکی بالا می‌رود", async () => {
    await expect(consumeOtp(PHONE, "999999")).rejects.toMatchObject({ status: 400 });
    expect(store.attempts).toBe(1);
  });
});

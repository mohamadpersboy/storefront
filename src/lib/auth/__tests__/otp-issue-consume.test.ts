/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 5.1 / D1 — چرخه کامل OTP ۶ رقمی: صدور، ارسال مجدد (Cooldown)، سقف ساعتی،
 * انقضا، مصرف و سقف تلاش نادرست. تولید و Hash واقعی‌اند؛ فقط Store و پیامک Fake.
 * Fake Store: منطق را اثبات می‌کند، نه رفتار واقعی Mongo (NOT VERIFIED تا Integration).
 */
type Row = {
  _id: string;
  phoneNumber: string;
  codeHash: string;
  attempts: number;
  consumedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
};
const { rows, sms } = vi.hoisted(() => ({
  rows: [] as any[],
  sms: { sent: [] as { phone: string; code: string }[], fail: false },
}));

vi.mock("@/lib/sms/send-otp-sms", () => ({
  sendOtpSms: async (phone: string, code: string) => {
    if (sms.fail) throw new Error("sms down");
    sms.sent.push({ phone, code });
  },
}));

vi.mock("@/models/Otp", () => {
  const q = (get: () => any) => {
    const o: any = {
      sort: () => o,
      limit: (n: number) => {
        const g = get;
        get = () => g().slice(0, n);
        return o;
      },
      lean: async () => get(),
      then: (res: any, rej: any) => Promise.resolve(get()).then(res, rej),
    };
    return o;
  };
  const byNewest = (a: Row, b: Row) => b.createdAt.getTime() - a.createdAt.getTime();
  return {
    Otp: {
      find: (f: any) =>
        q(() => (rows as Row[]).filter((r) => r.phoneNumber === f.phoneNumber && r.createdAt >= f.createdAt.$gte).sort(byNewest)),
      create: async (d: any) => {
        rows.push({ _id: `o${rows.length + 1}`, attempts: 0, consumedAt: null, createdAt: new Date(), ...d });
      },
      findOne: (f: any) =>
        q(() => {
          const m = (rows as Row[])
            .filter((r) => r.phoneNumber === f.phoneNumber && r.consumedAt === null && r.expiresAt > f.expiresAt.$gt)
            .sort(byNewest);
          return m[0] ?? null;
        }),
      findOneAndUpdate: (f: any, u: any) =>
        q(() => {
          const r = (rows as Row[]).find((x) => x._id === f._id);
          if (!r) return null;
          if (f.consumedAt === null && r.consumedAt !== null) return null;
          if (f.attempts?.$lt !== undefined && !(r.attempts < f.attempts.$lt)) return null;
          if (u.$inc?.attempts) r.attempts += u.$inc.attempts;
          return { ...r };
        }),
      updateOne: async (f: any, u: any) => {
        const r = (rows as Row[]).find((x) => x._id === f._id);
        if (!r || (f.consumedAt === null && r.consumedAt !== null)) return { modifiedCount: 0 };
        if (u.$set?.consumedAt) r.consumedAt = u.$set.consumedAt;
        return { modifiedCount: 1 };
      },
    },
  };
});

import { issueOtp, consumeOtp, OtpRateLimitError, OtpSendError } from "@/lib/auth/otp-flow";
import { OTP_LENGTH, OTP_EXPIRY_SECONDS, OTP_RESEND_COOLDOWN_SECONDS, OTP_MAX_ATTEMPTS } from "@/lib/auth/otp";

const PHONE = "09121234567";
const advance = (sec: number) => vi.setSystemTime(new Date(Date.now() + sec * 1000));
const lastCode = () => sms.sent[sms.sent.length - 1].code;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
  rows.length = 0;
  sms.sent.length = 0;
  sms.fail = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe("OTP ۶ رقمی — صدور و ارسال", () => {
  it("1: کد ارسال‌شده ۶ رقم است و فقط Hash ذخیره می‌شود", async () => {
    const r = await issueOtp(PHONE);
    expect(r.expiresInSeconds).toBe(OTP_EXPIRY_SECONDS);
    expect(OTP_LENGTH).toBe(6);
    expect(lastCode()).toMatch(/^[1-9]\d{5}$/);
    expect(rows[0].codeHash).not.toContain(lastCode());
  });

  it("2: ارسال مجدد قبل از Cooldown رد می‌شود", async () => {
    await issueOtp(PHONE);
    advance(OTP_RESEND_COOLDOWN_SECONDS - 5);
    await expect(issueOtp(PHONE)).rejects.toBeInstanceOf(OtpRateLimitError);
    expect(sms.sent).toHaveLength(1);
  });

  it("3: بعد از Cooldown ارسال مجدد کار می‌کند و کد قبلی بی‌اثر می‌شود", async () => {
    await issueOtp(PHONE);
    const first = lastCode();
    advance(OTP_RESEND_COOLDOWN_SECONDS + 1);
    await issueOtp(PHONE);
    const second = lastCode();
    if (first !== second) {
      await expect(consumeOtp(PHONE, first)).rejects.toMatchObject({ status: 400 });
    }
    await expect(consumeOtp(PHONE, second)).resolves.toBeUndefined();
  });

  it("4: سقف ساعتی: ششمین درخواست در یک ساعت رد می‌شود", async () => {
    for (let i = 0; i < 5; i++) {
      await issueOtp(PHONE);
      advance(OTP_RESEND_COOLDOWN_SECONDS + 1);
    }
    await expect(issueOtp(PHONE)).rejects.toBeInstanceOf(OtpRateLimitError);
    expect(sms.sent).toHaveLength(5);
  });

  it("5: شکست ارسال پیامک ← OtpSendError (بدون موفقیت دروغ)", async () => {
    sms.fail = true;
    await expect(issueOtp(PHONE)).rejects.toBeInstanceOf(OtpSendError);
  });
});

describe("OTP ۶ رقمی — مصرف", () => {
  it("6: کد درست قبل از انقضا پذیرفته می‌شود و فقط یک‌بار", async () => {
    await issueOtp(PHONE);
    const code = lastCode();
    await expect(consumeOtp(PHONE, code)).resolves.toBeUndefined();
    await expect(consumeOtp(PHONE, code)).rejects.toMatchObject({ status: 400 });
  });

  it("7: بعد از انقضا (۱۲۰ ثانیه) حتی کد درست رد می‌شود", async () => {
    await issueOtp(PHONE);
    const code = lastCode();
    advance(OTP_EXPIRY_SECONDS + 1);
    await expect(consumeOtp(PHONE, code)).rejects.toMatchObject({ status: 400 });
  });

  it("8: درست قبل از انقضا هنوز معتبر است", async () => {
    await issueOtp(PHONE);
    const code = lastCode();
    advance(OTP_EXPIRY_SECONDS - 2);
    await expect(consumeOtp(PHONE, code)).resolves.toBeUndefined();
  });

  it("9: سقف تلاش نادرست با ۶ رقم حفظ شده: بعد از سقف، کد درست هم رد می‌شود", async () => {
    await issueOtp(PHONE);
    const right = lastCode();
    const wrong = right === "999999" ? "999998" : "999999";
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      await expect(consumeOtp(PHONE, wrong)).rejects.toMatchObject({ status: 400 });
    }
    await expect(consumeOtp(PHONE, right)).rejects.toMatchObject({ status: 429 });
  });

  it("10: کد ۴ رقمی قدیمی هرگز پذیرفته نمی‌شود (کد ارسالی ۶ رقم است)", async () => {
    await issueOtp(PHONE);
    await expect(consumeOtp(PHONE, lastCode().slice(0, 4))).rejects.toMatchObject({ status: 400 });
  });
});

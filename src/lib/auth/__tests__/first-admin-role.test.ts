import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 5 (امنیت) — «اولین کاربر = Super Admin» نباید فقط به Flag تکیه کند.
 * سناریوی Cutover: کاربران Restore شده‌اند ولی Collection `systemflags` نه؛
 * اولین مشتری جدید نباید Super Admin شود.
 */
const { state } = vi.hoisted(() => ({
  state: { usersExist: false, flagFree: true, created: [] as { phoneNumber: string; role: string }[] },
}));

vi.mock("@/lib/db/connect", () => ({ connectToDatabase: async () => undefined }));
vi.mock("@/lib/auth/otp-flow", () => ({
  consumeOtp: async () => undefined,
  OtpVerificationError: class extends Error {},
}));
vi.mock("@/lib/referrals/attach-referrer-on-signup", () => ({ attachReferrerOnSignup: async () => undefined }));
vi.mock("@/models/ReferralSettings", () => ({ getReferralSettings: async () => ({ enabled: true }) }));
vi.mock("@/lib/auth/session", () => ({
  createSessionToken: async () => "t",
  sessionCookieOptions: { name: "s", httpOnly: true, path: "/" },
}));
vi.mock("@/models/SystemFlag", () => ({
  claimFirstAdminSlot: async () => {
    if (!state.flagFree) return false;
    state.flagFree = false;
    return true;
  },
}));
vi.mock("@/models/User", () => ({
  User: {
    findOne: async () => null,
    exists: async () => (state.usersExist ? { _id: "x" } : null),
    create: async (d: { phoneNumber: string; role: string }) => {
      state.created.push(d);
      return { ...d, id: "u1", isActive: true, save: async () => undefined };
    },
  },
}));

import { POST } from "@/app/api/v1/auth/otp/verify/route";
import { NextRequest } from "next/server";

const verify = () =>
  POST(
    new NextRequest("http://localhost/api/v1/auth/otp/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phoneNumber: "09121234567", code: "123456" }),
    }),
  );

beforeEach(() => {
  state.usersExist = false;
  state.flagFree = true;
  state.created = [];
});

describe("نقش کاربر جدید در OTP verify", () => {
  it("1: دیتابیس کاملاً خالی ← اولین کاربر Super Admin", async () => {
    const res = await verify();
    expect(res.status).toBe(200);
    expect((await res.json()).data.welcome).toBeNull();
    expect(state.created[0].role).toBe("super_admin");
  });

  it("2: کاربران هستند ولی Flag نیست (Restore ناقص) ← مشتری، نه Super Admin (REPRO)", async () => {
    state.usersExist = true;
    state.flagFree = true;
    await verify();
    expect(state.created[0].role).toBe("customer");
  });

  it("3: Flag قبلاً Claim شده ← مشتری", async () => {
    state.flagFree = false;
    const body = await (await verify()).json();
    expect(body.data.welcome).toEqual({ referralEnabled: true, referralApplied: false });
    expect(state.created[0].role).toBe("customer");
  });

  it("4: کاربران هستند ← Flag مصرف نمی‌شود", async () => {
    state.usersExist = true;
    await verify();
    expect(state.flagFree).toBe(true);
  });
});

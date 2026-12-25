import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPendingReferralCode,
  normalizeReferralCode,
  readPendingReferralCode,
  savePendingReferralCode,
} from "./pending-code";

const DAY = 86_400_000;

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});

describe("کد دعوتِ لینک", () => {
  it("ارقام فارسی، حروف کوچک و فاصله یکدست می‌شوند", () => {
    expect(normalizeReferralCode(" ab۱۲-c٣ ")).toBe("AB12C3");
  });

  it("تا ۳۰ روز می‌ماند، بعد نادیده گرفته می‌شود", () => {
    savePendingReferralCode("ABC123", 0);
    expect(readPendingReferralCode(30 * DAY)).toBe("ABC123");
    expect(readPendingReferralCode(30 * DAY + 1)).toBeNull();
    clearPendingReferralCode();
    expect(readPendingReferralCode(1)).toBeNull();
  });

  it("دادهٔ خراب یا حافظهٔ بسته خطا نمی‌دهد", () => {
    localStorage.setItem("sf-referral-code", "{bad");
    expect(readPendingReferralCode()).toBeNull();
    vi.stubGlobal("localStorage", undefined);
    expect(readPendingReferralCode()).toBeNull();
    expect(() => savePendingReferralCode("A")).not.toThrow();
  });
});

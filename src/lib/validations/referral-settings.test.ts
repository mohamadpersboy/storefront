import { describe, expect, it } from "vitest";
import { updateReferralSettingsSchema } from "./referral-settings";
import { payReferralRewardsSchema } from "./referral-rewards";

const valid = { enabled: true, maxReferralsPerUser: 10, rewardPercentage: 2.5, rewardMonths: 6 };
const accepts = (change: Record<string, unknown>) =>
  updateReferralSettingsSchema.safeParse({ ...valid, ...change }).success;

describe("updateReferralSettingsSchema", () => {
  it("تنظیم کامل و مقدارهای نامحدود را می‌پذیرد", () => {
    expect(accepts({})).toBe(true);
    expect(accepts({ maxReferralsPerUser: null })).toBe(true);
    expect(accepts({ rewardMonths: null })).toBe(true);
    expect(accepts({ rewardPercentage: 0.29 })).toBe(true);
  });

  it("درصد بیرون از بازه یا با بیش از دو رقم اعشار رد می‌شود", () => {
    for (const rewardPercentage of [-1, 100.5, 1.234]) expect(accepts({ rewardPercentage })).toBe(false);
  });

  it("فعال کردن بدون درصد رد می‌شود، ولی خاموش با درصد صفر مجاز است", () => {
    expect(accepts({ rewardPercentage: 0 })).toBe(false);
    expect(accepts({ enabled: false, rewardPercentage: 0 })).toBe(true);
  });

  it("مدت و سقف دعوت باید عدد کامل و حداقل ۱ باشند", () => {
    for (const value of [0, 1.5]) {
      expect(accepts({ rewardMonths: value })).toBe(false);
      expect(accepts({ maxReferralsPerUser: value })).toBe(false);
    }
  });

  it("نبودن کلید فعال بودن رد می‌شود", () => {
    expect(accepts({ enabled: undefined })).toBe(false);
  });
});

describe("payReferralRewardsSchema", () => {
  it("دوره معتبر و جمع مثبت می‌خواهد", () => {
    const ok = (value: unknown) => payReferralRewardsSchema.safeParse(value).success;
    expect(ok({ period: "1405-09", expectedTotal: 1000 })).toBe(true);
    expect(ok({ period: "1405-9", expectedTotal: 1000 })).toBe(false);
    expect(ok({ period: "1405-09", expectedTotal: -1 })).toBe(false);
    expect(ok({ period: "1405-09" })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { resolveCouponState } from "./coupon-state";

const now = new Date("2026-12-24T12:00:00Z");
const later = new Date("2027-01-01T00:00:00Z");
const earlier = new Date("2026-12-01T00:00:00Z");
const coupon = { status: "active" as const, startsAt: null, expiresAt: later, usageLimit: null, usedCount: 0 };
const usage = { usedByUser: 0, allowedUses: null, now };

describe("resolveCouponState (FIX-010)", () => {
  it.each([
    ["usable", {}, {}],
    ["usable", {}, { usedByUser: 1, allowedUses: 2 }],
    ["used_up", {}, { usedByUser: 1, allowedUses: 1 }],
    ["used_up", { expiresAt: earlier }, { usedByUser: 1, allowedUses: 1 }],
    ["expired", { expiresAt: earlier }, {}],
    ["inactive", { status: "inactive" as const }, {}],
    ["not_started", { startsAt: later }, {}],
    ["sold_out", { usageLimit: 5, usedCount: 5 }, {}],
  ])("%s", (expected, couponPatch, usagePatch) => {
    expect(resolveCouponState({ ...coupon, ...couponPatch }, { ...usage, ...usagePatch })).toBe(expected);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const safeCreate = vi.fn();
const safeCreateMany = vi.fn();
vi.mock("./service", () => ({
  safeCreateNotification: (...a: unknown[]) => safeCreate(...a),
  safeCreateNotifications: (...a: unknown[]) => safeCreateMany(...a),
}));

import {
  notifyCouponCreated,
  notifyOrderCreated,
  notifyOrderStatusChanged,
  notifyPaymentResult,
  notifyReferralFirstPurchase,
  notifyReferralReward,
  notifyReferralSignup,
} from "./events";

const now = new Date("2026-09-29T10:00:00Z");
const coupon = (over = {}) => ({
  id: "c1",
  code: "SUMMER20",
  discountPercentage: 20,
  maxDiscountAmount: null,
  minOrderAmount: 0,
  startsAt: null,
  expiresAt: new Date("2026-10-30T00:00:00Z"),
  type: "public" as const,
  status: "active" as const,
  allowedUsers: [] as string[],
  ...over,
});

beforeEach(() => {
  safeCreate.mockReset();
  safeCreateMany.mockReset();
});

describe("coupon notifications", () => {
  it("public active coupon → one public notification with a coupon snapshot", async () => {
    await notifyCouponCreated(coupon(), now);
    const n = safeCreate.mock.calls[0][0];
    expect(n).toMatchObject({
      audience: "public",
      type: "coupon",
      ref: { kind: "coupon", id: "c1" },
      dedupeKey: "coupon-public:c1",
      expiresAt: new Date("2026-10-30T00:00:00Z"),
    });
    expect(n.content).toContain("SUMMER20");
    expect(n.publishAt).toEqual(now);
    expect(n.meta).toEqual({
      kind: "coupon",
      code: "SUMMER20",
      discountPercentage: 20,
      maxDiscountAmount: null,
      minOrderAmount: 0,
      expiresAt: "2026-10-30T00:00:00.000Z",
    });
  });

  it("a coupon that starts later is published at its start time", async () => {
    const startsAt = new Date("2026-10-05T00:00:00Z");
    await notifyCouponCreated(coupon({ startsAt }), now);
    expect(safeCreate.mock.calls[0][0].publishAt).toEqual(startsAt);
  });

  it("private coupon → one personal notification per allowed user", async () => {
    await notifyCouponCreated(coupon({ type: "private", allowedUsers: ["u1", "u2"] }), now);
    expect(safeCreate).not.toHaveBeenCalled();
    const list = safeCreateMany.mock.calls[0][0];
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ audience: "user", userId: "u1", dedupeKey: "coupon-personal:c1:u1" });
    expect(list[1].dedupeKey).toBe("coupon-personal:c1:u2");
  });

  it("inactive or already-expired coupons never notify", async () => {
    await notifyCouponCreated(coupon({ status: "inactive" }), now);
    await notifyCouponCreated(coupon({ expiresAt: new Date("2026-09-01T00:00:00Z") }), now);
    expect(safeCreate).not.toHaveBeenCalled();
    expect(safeCreateMany).not.toHaveBeenCalled();
  });
});

describe("order notifications", () => {
  it("order created links to the order and is keyed by order id", async () => {
    await notifyOrderCreated({ orderId: "o1", orderNumber: 1001, customerId: "u1" });
    expect(safeCreate.mock.calls[0][0]).toMatchObject({
      audience: "user",
      userId: "u1",
      type: "order",
      link: "/orders/o1",
      dedupeKey: "order-created:o1",
      meta: { kind: "order", orderNumber: 1001, status: "pending" },
    });
  });

  it("status change is keyed by (order, status) so it cannot duplicate", async () => {
    await notifyOrderStatusChanged({ orderId: "o1", orderNumber: 1001, customerId: "u1", status: "shipped" });
    expect(safeCreate.mock.calls[0][0].dedupeKey).toBe("order-status:o1:shipped");
    expect(safeCreate.mock.calls[0][0].meta).toEqual({
      kind: "order",
      orderNumber: 1001,
      status: "shipped",
    });
  });

  it("does not create a notification for the pending status", async () => {
    await notifyOrderStatusChanged({ orderId: "o1", orderNumber: 1, customerId: "u1", status: "pending" });
    expect(safeCreate).not.toHaveBeenCalled();
  });

  it("payment success and failure use different keys", async () => {
    await notifyPaymentResult({ paymentId: "p1", orderId: "o1", orderNumber: 1, customerId: "u1", success: true });
    await notifyPaymentResult({ paymentId: "p1", orderId: "o1", orderNumber: 1, customerId: "u1", success: false });
    expect(safeCreate.mock.calls.map((c) => c[0].dedupeKey)).toEqual(["payment-success:p1", "payment-failed:p1"]);
    expect(safeCreate.mock.calls.map((c) => c[0].meta.payment)).toEqual(["success", "failed"]);
  });
});

describe("referral notifications", () => {
  it("signup, first purchase and reward go to the referrer, once per event", async () => {
    await notifyReferralSignup({
      referralId: "r1",
      referrerId: "u9",
      invitee: { fullName: "علی رضایی", phoneNumber: "09123334321" },
    });
    expect(safeCreate.mock.calls[0][0].content).toContain("علی رضایی با شماره \u2066۰۹۱۲***۴۳۲۱\u2069");
    await notifyReferralFirstPurchase({ referralId: "r1", referrerId: "u9" });
    await notifyReferralReward({
      payoutId: "p1",
      periodKey: "1405-09",
      periodLabel: "۲۴ آبان تا ۲۳ آذر ۱۴۰۵",
      referrerId: "u9",
      amount: 250000,
    });
    const calls = safeCreate.mock.calls.map((c) => c[0]);
    expect(calls.every((c) => c.userId === "u9" && c.type === "referral")).toBe(true);
    expect(calls.map((c) => c.dedupeKey)).toEqual([
      "referral-signup:r1",
      "referral-first-purchase:r1",
      "referral-reward:1405-09:u9",
    ]);
    expect(calls[2].content).toContain("۲۵۰");
    expect(calls[2].content).toContain("۲۴ آبان تا ۲۳ آذر ۱۴۰۵");
  });
});

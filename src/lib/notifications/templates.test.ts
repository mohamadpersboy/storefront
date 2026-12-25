import { describe, expect, it } from "vitest";
import { dedupeKeys } from "./dedupe";
import {
  couponExpiryReminderText,
  couponMeta,
  inferLegacyOrderMeta,
  orderCreatedText,
  paymentFailedText,
  paymentSuccessText,
  dailySpecialOfferText,
  orderStatusText,
  personalCouponText,
  publicCouponText,
  stripCouponLines,
} from "./templates";

const coupon = {
  code: "SUMMER20",
  discountPercentage: 20,
  maxDiscountAmount: 500000,
  minOrderAmount: 1000000,
  expiresAt: new Date("2026-10-15T00:00:00Z"),
};

describe("notification templates", () => {
  it("has no message for the pending status (never a transition target)", () => {
    expect(orderStatusText("pending", 1001)).toBeNull();
  });

  it.each(["confirmed", "processing", "ready_to_ship", "shipped", "delivered", "cancelled", "returned"] as const)(
    "has a message for real status %s",
    (status) => {
      const text = orderStatusText(status, 1001);
      expect(text?.title).toBeTruthy();
      expect(text?.content).toContain("۱۰۰۱");
    },
  );

  it("cancelled text names the refunded amount only when money came back", () => {
    expect(orderStatusText("cancelled", 1001, 250000)?.content).toContain("کیف پول شما برگشت");
    expect(orderStatusText("cancelled", 1001)?.content).not.toContain("کیف پول");
  });

  it("coupon snapshot text includes code, percent, cap, minimum and expiry", () => {
    const { title, content } = publicCouponText(coupon);
    expect(title).toContain("۲۰");
    expect(content).toContain("SUMMER20");
    expect(content).toContain("حداکثر");
    expect(content).toContain("حداقل مبلغ سفارش");
    expect(content).toContain("اعتبار تا");
    expect(personalCouponText(coupon).title).toContain("اختصاصی");
  });

  it("omits cap and minimum lines when not set", () => {
    const { content } = publicCouponText({ ...coupon, maxDiscountAmount: null, minOrderAmount: 0 });
    expect(content).not.toContain("حداکثر");
    expect(content).not.toContain("حداقل مبلغ سفارش");
  });

  it("expiry reminder shows the ACTUAL remaining time, not the configured lead time", () => {
    const at = (h: number) => new Date(coupon.expiresAt.getTime() - h * 3600_000);
    expect(couponExpiryReminderText(coupon, at(24)).title).toContain("فقط ۲۴ ساعت");
    expect(couponExpiryReminderText(coupon, at(12)).title).toContain("فقط ۱۲ ساعت");
    expect(couponExpiryReminderText(coupon, at(3)).title).toContain("فقط ۳ ساعت");
    expect(couponExpiryReminderText(coupon, at(1)).title).toContain("فقط ۱ ساعت");
    const soon = couponExpiryReminderText(coupon, new Date(coupon.expiresAt.getTime() - 20 * 60_000)).title;
    expect(soon).toContain("کمتر از یک ساعت");
    expect(soon).not.toContain("فقط");
  });

  it("couponMeta is a JSON-safe snapshot (ISO expiry, no Date objects)", () => {
    expect(couponMeta(coupon)).toEqual({
      kind: "coupon",
      code: "SUMMER20",
      discountPercentage: 20,
      maxDiscountAmount: 500000,
      minOrderAmount: 1000000,
      expiresAt: "2026-10-15T00:00:00.000Z",
    });
  });

  it("stripCouponLines removes the structured lines but keeps other sentences", () => {
    expect(stripCouponLines(publicCouponText(coupon).content)).toBe("");
    // متن اعلان‌های قدیمی که هنوز در دیتابیس مانده‌اند.
    const reward = `به‌خاطر فعالیت زیرمجموعه شما\n${publicCouponText(coupon).content}`;
    const stripped = stripCouponLines(reward);
    expect(stripped).toContain("به‌خاطر فعالیت زیرمجموعه شما");
    expect(stripped).not.toContain("SUMMER20");
    expect(stripped).not.toContain("اعتبار تا");
  });

  it("rebuilds order meta for legacy notifications from the snapshot texts", () => {
    const created = orderCreatedText(10004);
    expect(inferLegacyOrderMeta(created.title, created.content)).toEqual({
      kind: "order",
      orderNumber: 10004,
      status: "pending",
    });
    const shipped = orderStatusText("shipped", 1001)!;
    expect(inferLegacyOrderMeta(shipped.title, shipped.content)).toMatchObject({
      orderNumber: 1001,
      status: "shipped",
    });
    const paid = paymentSuccessText(7);
    expect(inferLegacyOrderMeta(paid.title, paid.content)).toMatchObject({ payment: "success" });
    const failed = paymentFailedText(7);
    expect(inferLegacyOrderMeta(failed.title, failed.content)).toMatchObject({ payment: "failed" });
  });

  it("does not guess when the title or order number is unknown", () => {
    expect(inferLegacyOrderMeta("عنوان دلخواه", "سفارش شماره ۱۰۰۴")).toBeNull();
    expect(inferLegacyOrderMeta("سفارش شما ثبت شد", "بدون شماره")).toBeNull();
  });

  it("daily special offer uses Persian digits", () => {
    expect(dailySpecialOfferText(10).title).toContain("۱۰");
  });
});

describe("dedupeKeys", () => {
  it("are deterministic and distinct per subject", () => {
    expect(dedupeKeys.couponExpiry("c1", "u1")).toBe("coupon-expiry:c1:u1");
    expect(dedupeKeys.couponExpiry("c1", "u2")).not.toBe(dedupeKeys.couponExpiry("c1", "u1"));
    expect(dedupeKeys.orderStatus("o1", "shipped")).not.toBe(dedupeKeys.orderStatus("o1", "delivered"));
    expect(dedupeKeys.dailySpecialOffer("2026-09-29")).toBe("daily-special-offer:2026-09-29");
  });
});

export type CouponState =
  | "usable"
  | "used_up"
  | "sold_out"
  | "expired"
  | "not_started"
  | "inactive";

type CouponRules = {
  status: "active" | "inactive";
  startsAt?: Date | null;
  expiresAt: Date;
  usageLimit?: number | null;
  usedCount?: number;
};

/**
 * وضعیت یک کد برای یک مشتری. همان شرط‌های `validateCouponEligibility`
 * است، بدون مبلغ سفارش (که در این صفحه معلوم نیست).
 */
export function resolveCouponState(
  coupon: CouponRules,
  usage: { usedByUser: number; allowedUses: number | null; now: Date },
): CouponState {
  const { usedByUser, allowedUses, now } = usage;
  // «استفاده کردید» مقدم است: برای مشتری مهم‌ترین دلیل همین است.
  if (allowedUses !== null && usedByUser >= allowedUses) return "used_up";
  if (coupon.status !== "active") return "inactive";
  if (now > coupon.expiresAt) return "expired";
  if (coupon.startsAt && now < coupon.startsAt) return "not_started";
  if (coupon.usageLimit != null && (coupon.usedCount ?? 0) >= coupon.usageLimit) return "sold_out";
  return "usable";
}

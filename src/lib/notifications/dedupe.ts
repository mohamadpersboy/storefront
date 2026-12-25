/** سازنده‌های کلید یکتا برای اعلان‌های خودکار (Idempotency). */
export const dedupeKeys = {
  orderCreated: (orderId: string) => `order-created:${orderId}`,
  orderStatus: (orderId: string, status: string) => `order-status:${orderId}:${status}`,
  paymentSuccess: (paymentId: string) => `payment-success:${paymentId}`,
  paymentFailed: (paymentId: string) => `payment-failed:${paymentId}`,
  couponPublic: (couponId: string) => `coupon-public:${couponId}`,
  couponPersonal: (couponId: string, userId: string) => `coupon-personal:${couponId}:${userId}`,
  // هر تاریخ انقضای تازه یک اعلان تمدید؛ ذخیرهٔ دوبارهٔ همان تاریخ تکراری نمی‌سازد.
  couponExtended: (couponId: string, expiresAt: Date, userId?: string) =>
    `coupon-extended:${couponId}:${expiresAt.toISOString()}${userId ? `:${userId}` : ""}`,
  // فقط یک یادآوری برای هر (کوپن، کاربر)؛ عمداً بدون «ساعت» تا تغییر
  // config یادآوری دوم نسازد.
  couponExpiry: (couponId: string, userId: string) => `coupon-expiry:${couponId}:${userId}`,
  referralSignup: (referralId: string) => `referral-signup:${referralId}`,
  referralFirstPurchase: (referralId: string) => `referral-first-purchase:${referralId}`,
  referralReward: (periodKey: string, referrerId: string) =>
    `referral-reward:${periodKey}:${referrerId}`,
  dailySpecialOffer: (dateKey: string) => `daily-special-offer:${dateKey}`,
} as const;

export const DAILY_SPECIAL_OFFER_KEY_PREFIX = "daily-special-offer:";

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
  // همان اندازه‌ها برای هر کاربر حداکثر یک بار در روز (موجودی ممکن است چند بار صفر و پر شود).
  backInStock: (variantIds: string[], userId: string, dateKey: string) =>
    `back-in-stock:${[...variantIds].sort().join(",")}:${userId}:${dateKey}`,
  // درخواست صریح مشتری به سقف روزانه وابسته نیست؛ هر درخواست یک اعلان.
  stockAlert: (alertIds: string[]) => `stock-alert:${[...alertIds].sort().join(",")}`,
  dailySpecialOffer: (dateKey: string) => `daily-special-offer:${dateKey}`,
} as const;

export const DAILY_SPECIAL_OFFER_KEY_PREFIX = "daily-special-offer:";

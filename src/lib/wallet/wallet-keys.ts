/**
 * کلید Idempotency تعدیل دستی ادمین. با شناسه کاربر ترکیب می‌شود تا یک کلید تکراری
 * (یا عمداً مشترک) برای کاربر دیگر، تعدیل او را بی‌صدا نادیده نگیرد.
 */
export const manualAdjustKey = (userId: string, clientKey: string): string =>
  `manual-adjust:${userId}:${clientKey}`;

/** هر دعوت‌کننده در هر دوره پاداش فقط یک بار واریز می‌گیرد. */
export const referralRewardKey = (periodKey: string, referrerId: string): string =>
  `referral-reward:${periodKey}:${referrerId}`;

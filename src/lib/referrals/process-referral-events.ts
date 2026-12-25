import { Order } from "@/models/Order";
import { Referral } from "@/models/Referral";
import { notifyReferralFirstPurchase } from "@/lib/notifications/events";
import type { UserDocument } from "@/models/User";
import { generateUniqueReferralCode } from "@/lib/referrals/generate-codes";

/**
 * بعد از هر سفارش موفق (`createOrder`) صدا زده می‌شود — کاملاً
 * Best-effort: شکست این تابع هرگز نباید سفارشی که تازه با موفقیت ثبت
 * شده را Fail کند؛ Caller این را در `try/catch` صدا می‌زند.
 *
 * ۱. کد دعوت خودِ مشتری بعد از اولین خریدش فعال می‌شود (تصمیم
 *    کارفرما)؛ قبل از آن `User.referralCode` اصلاً وجود ندارد.
 * ۲. دعوت‌کننده از اولین خرید دوستش خبردار می‌شود.
 *
 * اینجا هیچ پاداشی داده نمی‌شود: پاداش فقط از سفارش تحویل‌شده حساب و با
 * تأیید مالک واریز می‌شود (`pay-rewards.ts`).
 */
export async function processReferralEventsAfterOrder(customer: UserDocument): Promise<void> {
  if (!customer.referralCode) {
    customer.referralCode = await generateUniqueReferralCode();
    await customer.save();
  }

  if (!customer.referredBy) return;

  const orderCount = await Order.countDocuments({ customer: customer._id });
  if (orderCount !== 1) return;

  const referral = await Referral.findOne({ invitee: customer._id }).select("referrer").lean();
  if (!referral) return;

  await notifyReferralFirstPurchase({
    referralId: referral._id,
    referrerId: referral.referrer,
  });
}

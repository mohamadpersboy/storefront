import { User, type UserDocument } from "@/models/User";
import { Referral } from "@/models/Referral";
import { getReferralSettings } from "@/models/ReferralSettings";
import { notifyReferralSignup } from "@/lib/notifications/events";

export type AttachReferrerResult = "attached" | "already" | "invalid" | "disabled" | "full";

/**
 * ثبت معرف برای کاربری که همین حالا ثبت‌نام کرده: یا هنگام ساخت حساب (کد از
 * لینک دعوت)، یا در مرحلهٔ خوش‌آمد (`complete-signup.ts`، کد دستی).
 *
 * - کد نامعتبر یا متعلق به خود کاربر `invalid` است.
 * - سیستم رفرال خاموش `disabled` است.
 * - سقف «حداکثر تعداد دعوت هر نفر» همین‌جا اعمال می‌شود (`full`).
 * - هر کاربر فقط یک معرف دارد. Index یکتای `invitee` برندهٔ دو درخواست
 *   هم‌زمان را تعیین می‌کند، پس `Referral` قبل از `referredBy` ساخته می‌شود.
 */
export async function attachReferrerOnSignup(
  newUser: UserDocument,
  referralCodeInput: string,
): Promise<AttachReferrerResult> {
  if (newUser.referredBy) return "already";

  const settings = await getReferralSettings();
  if (!settings.enabled) return "disabled";

  const code = referralCodeInput.trim().toUpperCase();
  const referrer = await User.findOne({ referralCode: code });
  if (!referrer || String(referrer._id) === String(newUser._id)) return "invalid";

  if (settings.maxReferralsPerUser !== null) {
    const totalReferred = await Referral.countDocuments({ referrer: referrer._id });
    if (totalReferred >= settings.maxReferralsPerUser) return "full";
  }

  let referral;
  try {
    referral = await Referral.create({ referrer: referrer._id, invitee: newUser._id, code });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return "already";
    throw error;
  }
  newUser.referredBy = referrer._id;
  await newUser.save();

  await notifyReferralSignup({ referralId: referral._id, referrerId: referrer._id, invitee: newUser });
  return "attached";
}

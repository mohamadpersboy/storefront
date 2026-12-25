import type { UserDocument } from "@/models/User";
import { Notification } from "@/models/Notification";
import { Referral } from "@/models/Referral";
import { ROLES } from "@/lib/constants/rbac";
import { dedupeKeys } from "@/lib/notifications/dedupe";
import { referralSignupText } from "@/lib/notifications/templates";
import {
  attachReferrerOnSignup,
  type AttachReferrerResult,
} from "@/lib/referrals/attach-referrer-on-signup";

/** کد دعوت فقط برای ثبت‌نام است؛ بعد از این مهلت، مرحلهٔ خوش‌آمد بسته می‌شود. */
export const SIGNUP_WINDOW_MS = 60 * 60 * 1000;

const REFERRAL_ERRORS: Record<Exclude<AttachReferrerResult, "attached">, string> = {
  invalid: "این کد دعوت پیدا نشد. کد را بررسی کنید یا جای آن را خالی بگذارید",
  full: "ظرفیت این کد دعوت پر شده است",
  disabled: "کد دعوت فعلاً فعال نیست",
  already: "برای شما قبلاً یک کد دعوت ثبت شده است",
};

export type CompleteSignupResult =
  | { ok: true }
  | { ok: false; status: number; message: string; field?: "referralCode" };

/**
 * نام و کد دعوتِ کاربر تازه را ذخیره می‌کند. اگر کد رد شود، نام هم ذخیره
 * نمی‌شود تا کاربر فرم را اصلاح و یک‌جا دوباره بفرستد.
 */
export async function completeSignup(
  user: UserDocument,
  input: { fullName?: string; referralCode?: string },
  now = new Date(),
): Promise<CompleteSignupResult> {
  if (user.role !== ROLES.CUSTOMER || now.getTime() - user.createdAt.getTime() > SIGNUP_WINDOW_MS) {
    return { ok: false, status: 409, message: "این مرحله فقط هنگام ثبت‌نام در دسترس است" };
  }

  if (input.fullName) user.fullName = input.fullName;

  if (input.referralCode) {
    const result = await attachReferrerOnSignup(user, input.referralCode);
    if (result !== "attached") {
      return { ok: false, status: 422, message: REFERRAL_ERRORS[result], field: "referralCode" };
    }
    return { ok: true };
  }

  await user.save();
  if (input.fullName && user.referredBy) await addNameToReferrerNotice(user);
  return { ok: true };
}

/** کد از لینک آمده و اعلان دعوت‌کننده قبل از وارد شدن نام ساخته شده است. */
async function addNameToReferrerNotice(user: UserDocument): Promise<void> {
  try {
    const referral = await Referral.findOne({ invitee: user._id }).select("_id").lean();
    if (!referral) return;
    await Notification.updateOne(
      { dedupeKey: dedupeKeys.referralSignup(String(referral._id)) },
      { $set: referralSignupText(user) },
    );
  } catch (error) {
    console.error("Failed to add invitee name to the referral notification:", error);
  }
}

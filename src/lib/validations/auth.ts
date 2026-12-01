import { z } from "zod";
import { OTP_CODE_REGEX, OTP_LENGTH } from "@/lib/auth/otp-constants";

const toFaDigits = (n: number) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

// Iranian mobile numbers: 09xxxxxxxxx (11 digits, starts with 09)
export const phoneNumberSchema = z
  .string()
  .trim()
  .regex(/^09\d{9}$/, "شماره موبایل معتبر نیست");

export const otpRequestSchema = z.object({
  phoneNumber: phoneNumberSchema,
});

export const otpVerifySchema = z.object({
  phoneNumber: phoneNumberSchema,
  code: z.string().trim().regex(OTP_CODE_REGEX, `کد تأیید باید ${toFaDigits(OTP_LENGTH)} رقم باشد`),
  /** کد رفرال اختیاری — فقط برای کاربری که دارد اولین بار ثبت‌نام می‌کند معنا دارد. */
  referralCode: z.string().trim().min(1).max(20).optional(),
});

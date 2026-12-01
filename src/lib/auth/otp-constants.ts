/**
 * ثابت‌های OTP که کلاینت هم می‌تواند وارد کند (بدون `env` و بدون `crypto`).
 * طول کد ۶ رقم است (Phase 5.1 / D1؛ قبلاً ۴ رقم = ۹٬۰۰۰ حالت). تغییر طول فقط
 * همین‌جا انجام شود: Schema، تولید کد، فرم‌ها و پیام‌ها همه از همین ثابت می‌خوانند.
 */
export const OTP_LENGTH = 6;
export const OTP_CODE_REGEX = new RegExp(`^\\d{${OTP_LENGTH}}$`);

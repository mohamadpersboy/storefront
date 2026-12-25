import { toEnglishDigits } from "@/lib/utils/format";

/**
 * کد دعوتی که با لینک آمده، تا ۳۰ روز در همین مرورگر می‌ماند. اگر بازدیدکننده
 * اول سایت را بگردد و بعد ثبت‌نام کند، کد گم نمی‌شود.
 */
const STORAGE_KEY = "sf-referral-code";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LENGTH = 20;

export function normalizeReferralCode(input: string): string {
  return toEnglishDigits(input).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, MAX_LENGTH);
}

export function savePendingReferralCode(code: string, now = Date.now()): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ code, savedAt: now }));
  } catch {
    // حافظهٔ مرورگر بسته است؛ کد داخل آدرس همین صفحه کار می‌کند.
  }
}

export function readPendingReferralCode(now = Date.now()): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as
      | { code?: unknown; savedAt?: unknown }
      | null;
    if (typeof saved?.code !== "string" || typeof saved.savedAt !== "number") return null;
    if (now - saved.savedAt > MAX_AGE_MS) return null;
    return normalizeReferralCode(saved.code) || null;
  } catch {
    return null;
  }
}

export function clearPendingReferralCode(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // چیزی برای پاک کردن نیست.
  }
}

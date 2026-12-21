import { isMediaUrlForFolder } from "@/lib/media/validation";

/**
 * لینک/تصویر اعلان: فقط مسیر داخلی (`/...`، نه `//host`) یا `https://`.
 * `javascript:`, `data:`, `http:` و ... رد می‌شوند.
 */
export function isSafeNotificationLink(value: string): boolean {
  if (value.length === 0 || value.length > 500) return false;
  if (/[\s\u0000-\u001f]/.test(value)) return false;
  if (value.startsWith("/")) return !value.startsWith("//") && !value.includes("\\");
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

/** تصویر اعلان فقط از مسیر اختصاصی آپلود اعلان‌ها مجاز است. */
export function isSafeNotificationImageUrl(value: string): boolean {
  return value.length <= 500 && isMediaUrlForFolder(value, "notifications");
}

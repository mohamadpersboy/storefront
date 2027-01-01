import { z } from "zod";

/**
 * سرور به این نشانی درخواست می‌فرستد، پس فقط سرویس‌های شناخته‌شده پوش
 * پذیرفته می‌شوند؛ وگرنه هر کاربر می‌توانست سرور را به هر آدرسی بفرستد (SSRF).
 */
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

export function isAllowedPushEndpoint(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    (PUSH_HOSTS.includes(url.hostname) ||
      PUSH_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix)))
  );
}

const endpointSchema = z
  .string()
  .max(2048)
  .refine(isAllowedPushEndpoint, "این مرورگر پشتیبانی نمی‌شود");

/** کلیدها طول ثابت دارند: ۶۵ بایت و ۱۶ بایت به‌صورت base64url. */
export const pushSubscriptionSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/),
  }),
});

export const pushUnsubscribeSchema = z.object({ endpoint: z.string().min(1).max(2048) });

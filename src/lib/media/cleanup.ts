import { env } from "@/config/env";
import { SAFE_MEDIA_ID, removeManyMedia } from "@/lib/media/ftp-storage";

/** Returns the media key when `url` points at our public media host, else null. */
export function mediaKeyFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const prefix = `${env.FTP_PUBLIC_BASE_URL.replace(/\/+$/, "")}/`;
  if (!url.startsWith(prefix)) return null;
  const key = url.slice(prefix.length);
  return SAFE_MEDIA_ID.test(key) ? key : null;
}

/** Finds every media key referenced by URL inside free text (e.g. sanitized HTML). */
export function mediaKeysInText(text: string | null | undefined): string[] {
  if (!text) return [];
  const prefix = `${env.FTP_PUBLIC_BASE_URL.replace(/\/+$/, "")}/`;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = text.match(new RegExp(`${escaped}[a-z0-9-]+/[a-f0-9-]+\\.webp`, "g")) ?? [];
  return found.map((match) => mediaKeyFromUrl(match)).filter((key): key is string => key !== null);
}

/** Keys present before the change and absent after it. */
export function keysToRelease(
  before: Iterable<string | null | undefined>,
  after: Iterable<string | null | undefined>,
): string[] {
  const kept = new Set<string>();
  for (const key of after) if (key) kept.add(key);
  const released = new Set<string>();
  for (const key of before) if (key && !kept.has(key) && SAFE_MEDIA_ID.test(key)) released.add(key);
  return [...released];
}

/**
 * Best-effort cleanup. Call it only AFTER the database change succeeded.
 * It never throws: a failure leaves an orphan file, which the orphan report finds.
 */
export async function releaseMedia(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    const failed = await removeManyMedia(keys);
    if (failed.length > 0) console.warn(`media cleanup: ${failed.length} file(s) not removed`);
  } catch {
    console.warn("media cleanup failed");
  }
}

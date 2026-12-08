/**
 * In-memory sliding-window limiter for uploads. The app runs as one container,
 * so a per-process counter is enough. A restart resets the counters; the size
 * caps and the FTP connection cap still apply.
 */
const hits = new Map<string, number[]>();
const MAX_KEYS = 5_000;

export function takeUploadSlot(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): { ok: true } | { ok: false; retryAfterSeconds: number } {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000)) };
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > MAX_KEYS) {
    for (const [storedKey, times] of hits) {
      if (times.every((time) => now - time >= windowMs)) hits.delete(storedKey);
    }
  }
  return { ok: true };
}

export function resetUploadLimits(): void {
  hits.clear();
}

/**
 * علاقه‌مندی‌های مشتریِ واردنشده، فقط روی همین مرورگر (جدیدترین اول).
 * بعد از ورود با `mergeGuestFavorites` به حساب منتقل و از مرورگر پاک می‌شوند.
 */
const STORAGE_KEY = "sf-guest-favorites";
const CHANGE_EVENT = "sf-guest-favorites-change";
const MERGE_TIMEOUT_MS = 8000;
const PRODUCT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

/** سقف فهرست مهمان؛ با پر شدن آن، قدیمی‌ترین محصول کنار می‌رود. */
export const MAX_GUEST_FAVORITES = 100;

export function readGuestFavorites(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(saved)) return [];
    const ids = saved.filter((id): id is string => typeof id === "string" && PRODUCT_ID_REGEX.test(id));
    return [...new Set(ids)].slice(0, MAX_GUEST_FAVORITES);
  } catch {
    return [];
  }
}

/** `false` یعنی حافظهٔ مرورگر بسته است و چیزی ذخیره نشد. */
function write(ids: string[]): boolean {
  try {
    if (ids.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(0, MAX_GUEST_FAVORITES)));
  } catch {
    return false;
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function isGuestFavorite(productId: string): boolean {
  return readGuestFavorites().includes(productId);
}

export function addGuestFavorite(productId: string): boolean {
  return write([productId, ...readGuestFavorites().filter((id) => id !== productId)]);
}

export function removeGuestFavorites(productIds: string[]): boolean {
  const removed = new Set(productIds);
  return write(readGuestFavorites().filter((id) => !removed.has(id)));
}

/** برای `useSyncExternalStore`: تغییر همین تب و تب‌های دیگر. */
export function subscribeGuestFavorites(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * فهرست مهمان را به حساب کاربرِ واردشده اضافه می‌کند. هرگز خطا نمی‌اندازد تا
 * جلوی ورود را نگیرد؛ اگر شکست بخورد، فهرست در مرورگر می‌ماند و صفحهٔ
 * علاقه‌مندی‌ها دوباره تلاش می‌کند. خروجی: آیا چیزی منتقل شد.
 */
export async function mergeGuestFavorites(): Promise<boolean> {
  const productIds = readGuestFavorites();
  if (productIds.length === 0) return false;
  try {
    const response = await fetch("/api/v1/favorites/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productIds }),
      signal: AbortSignal.timeout(MERGE_TIMEOUT_MS),
    });
    if (!response.ok) return false;
    // فقط همان‌هایی که فرستاده شد؛ شاید تب دیگری هم‌زمان چیزی اضافه کرده باشد.
    removeGuestFavorites(productIds);
    return true;
  } catch {
    return false;
  }
}

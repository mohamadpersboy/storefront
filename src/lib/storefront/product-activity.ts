import { localDateKey } from "@/lib/notifications/timezone";
import type { ProductActivityEvent } from "@/lib/validations/product-activity";

/** کلیدهای ثبت‌شده امروز، برای این‌که هر مرورگر روزی یک بار شمرده شود. */
const STORAGE_KEY = "sf-product-activity";
const MAX_KEYS = 1000;

type Saved = { day: string; keys: string[] };

/** وقتی حافظه مرورگر بسته است، فقط تا بسته شدن صفحه یادش می‌ماند. */
let memory: Saved = { day: "", keys: [] };
const selectedVariants = new Map<string, string>();

function read(day: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Saved | null;
    if (saved?.day === day && Array.isArray(saved.keys)) return saved.keys;
  } catch {
    // حافظه بسته یا خراب است.
  }
  return memory.day === day ? memory.keys : [];
}

function write(day: string, keys: string[]) {
  memory = { day, keys: keys.slice(-MAX_KEYS) };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // همان نسخه داخل حافظه صفحه کافی است.
  }
}

/** یک بار در روز برای هر کار. شکست، بی‌صداست و دفعه بعد دوباره تلاش می‌شود. */
export async function sendProductActivity(
  event: ProductActivityEvent,
  productId: string,
  variantId: string | null = null,
): Promise<void> {
  const day = localDateKey(new Date(), "Asia/Tehran");
  const key = [event, productId, variantId ?? ""].join(":");
  const keys = read(day);
  if (keys.includes(key)) return;
  // قبل از ارسال ثبت می‌شود تا دو ضربه پشت سر هم دو بار شمرده نشود.
  write(day, [...keys, key]);

  try {
    const response = await fetch("/api/v1/products/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, productId, variantId }),
      keepalive: true,
    });
    if (response.ok) return;
  } catch {
    // پایین‌تر آزاد می‌شود.
  }
  write(day, read(day).filter((saved) => saved !== key));
}

/** اندازه‌ای که الان روی صفحه محصول انتخاب شده است. */
export function setSelectedVariant(productId: string, variantId: string) {
  selectedVariants.set(productId, variantId);
}

/** علاقه‌مندی همراه اندازه‌ای ثبت می‌شود که مشتری همان لحظه می‌بیند. */
export function sendFavoriteActivity(productId: string) {
  void sendProductActivity("favorite", productId, selectedVariants.get(productId) ?? null);
}

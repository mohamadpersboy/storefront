import type { Metadata } from "next";

/**
 * آدرس عمومی سایت برای موتورهای جستجو. عمداً ثابت است و از
 * `NEXT_PUBLIC_APP_URL` خوانده نمی‌شود: آن مقدار هنگام Build ساختگی است و در
 * Staging فرق دارد، و صفحه‌های ISR همان مقدار غلط را نگه می‌داشتند.
 * این فایل از `next.config.ts` هم Import می‌شود؛ وابستگی دیگری اضافه نکنید.
 */
export const SITE_URL = "https://saghatchi.ir";
export const SITE_NAME = "فرش سقطچی";

/** بخش‌هایی که نباید در گوگل بیایند (هدر `X-Robots-Tag` در `next.config.ts`). */
export const PRIVATE_PATH_PREFIXES = [
  "/dashboard",
  "/api",
  "/login",
  "/account",
  "/cart",
  "/orders",
  "/favorites",
  "/notifications",
  "/pay",
  "/payment",
  "/wallet",
  "/r",
] as const;

/** صفحه‌های عمومی ثابت. محصول و دسته‌بندی از دیتابیس اضافه می‌شوند. */
export const PUBLIC_STATIC_PATHS = [
  "/",
  "/categories",
  "/categories/all",
  "/seller-picks",
  "/about",
  "/contact",
  "/faq",
  "/terms",
] as const;

export function absoluteUrl(path: string): string {
  return path === "/" ? SITE_URL : `${SITE_URL}${path}`;
}

const MAX_DESCRIPTION_LENGTH = 160;

/** متن آزاد را برای توضیح گوگل یک‌خطی و کوتاه می‌کند (بدون شکستن کلمه). */
export function toMetaDescription(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= MAX_DESCRIPTION_LENGTH) return clean;
  const cut = clean.slice(0, MAX_DESCRIPTION_LENGTH - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

type PublicPageMetadataInput = {
  /** بدون نام سایت؛ قالب عنوان در `layout.tsx` ریشه آن را اضافه می‌کند. */
  title: string;
  description: string;
  path: string;
  image?: string | null;
};

/** عنوان، توضیح، آدرس اصلی و پیش‌نمایش اشتراک‌گذاری یک صفحه عمومی. */
export function publicPageMetadata({ title, description, path, image }: PublicPageMetadataInput): Metadata {
  const metaDescription = toMetaDescription(description);
  const images = [image || absoluteUrl("/icons/icon-512.png")];
  return {
    title,
    description: metaDescription,
    alternates: { canonical: absoluteUrl(path) },
    openGraph: {
      type: "website",
      locale: "fa_IR",
      siteName: SITE_NAME,
      title,
      description: metaDescription,
      url: absoluteUrl(path),
      images,
    },
    twitter: { card: image ? "summary_large_image" : "summary", title, description: metaDescription, images },
  };
}

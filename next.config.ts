import type { NextConfig } from "next";
import { PRIVATE_PATH_PREFIXES } from "./src/lib/seo/site";

// Docker Phase 1: خروجی Standalone فقط وقتی فعال می‌شود که Build داخل
// Docker با DOCKER_BUILD=1 اجرا شود. Build فعلی Vercel (بدون این متغیر)
// دقیقاً مثل قبل می‌ماند.
const isDockerBuild = process.env.DOCKER_BUILD === "1";

// F1 (فاز ۹، فقط Image مخصوص Staging): با ISR_FLUSH_TO_DISK=0 در زمان Build،
// Next.js ISR و کش دیسکی تصاویر را روی دیسک نمی‌نویسد تا اپ با فایل‌سیستم
// read_only اجرا شود. بدون این متغیر (Build عادی، Production و Vercel) هیچ کلیدی
// اضافه نمی‌شود و پیش‌فرض Next (isrFlushToDisk=true) دقیقاً مثل قبل می‌ماند.
const disableIsrFlushToDisk = process.env.ISR_FLUSH_TO_DISK === "0";

// Phase 9.7 (فقط Image مخصوص Staging): با ISR_FLUSH_TO_DISK=1 در زمان Build، مقدار
// experimental.isrFlushToDisk=true «صریح» نوشته می‌شود (معماری A: read_only + tmpfs روی
// route-cache + Volume کش تصاویر). مقدار مؤثر با پیش‌فرض Next (true) یکی است؛ فقط صریح و
// قابل‌اثبات در required-server-files.json است. بدون این متغیر هیچ کلیدی اضافه نمی‌شود.
const enableIsrFlushToDisk = process.env.ISR_FLUSH_TO_DISK === "1";

// The media hostname is derived from the same public base URL used by the storage adapter.
// This value is supplied as a Docker build argument; Vercel/Cloudinary builds may omit it.
const mediaPublicBaseUrl = process.env.MEDIA_PUBLIC_BASE_URL;
const mediaHostname = mediaPublicBaseUrl ? new URL(mediaPublicBaseUrl).hostname : null;

const nextConfig: NextConfig = {
  ...(isDockerBuild ? { output: "standalone" as const } : {}),
  ...(disableIsrFlushToDisk ? { experimental: { isrFlushToDisk: false } } : {}),
  ...(enableIsrFlushToDisk ? { experimental: { isrFlushToDisk: true } } : {}),
  images: {
    // VPS only: the optimizer cache shares one disk with MongoDB and the media files.
    ...(isDockerBuild ? { maximumDiskCacheSize: 1024 ** 3 } : {}),
    remotePatterns: mediaHostname ? [{ protocol: "https", hostname: mediaHostname }] : [],
  },
  async headers() {
    return [
      {
        // هدرهای امنیتی پایه (Phase 5). HSTS و CSP عمداً اینجا نیستند: HSTS همراه
        // HTTPS در Nginx (فاز ۹)، و CSP اول Report-Only و تست‌شده (فاز ۹/۱۲).
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
      // بخش‌های خصوصی در گوگل نمی‌آیند (FIX-003).
      ...PRIVATE_PATH_PREFIXES.map((prefix) => ({
        source: `${prefix}/:path*`,
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      })),
      {
        // بدون این هدر، بعضی CDN/مرورگرها ممکن است sw.js را برای
        // مدتی Cache کنند و نسخه جدید Service Worker دیر اعمال شود.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
    ];
  },
};

export default nextConfig;

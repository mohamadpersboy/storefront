import { z } from "zod";

/**
 * Centralized, validated environment variables.
 *
 * Never read `process.env.X` directly elsewhere in the app — import
 * `env` from this file instead. This guarantees required secrets are
 * present at startup instead of failing deep inside a request handler,
 * and keeps every consumer statically typed.
 */
const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  // Database
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),

  // Auth
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 chars"),
  OTP_HASH_SECRET: z
    .string()
    .min(32, "OTP_HASH_SECRET must be at least 32 chars"),

  // Media files live on the VPS disk (a mounted volume) and are served by Nginx.
  MEDIA_LOCAL_DIR: z.preprocess(emptyToUndefined, z.string().startsWith("/").default("/srv/media")),
  MEDIA_MIN_FREE_MB: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).default(10240)),
  MEDIA_PUBLIC_BASE_URL: z.string().url().refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  }, "MEDIA_PUBLIC_BASE_URL must be a clean HTTPS URL"),

  // SMS.ir
  SMS_IR_API_KEY: z.string().min(1),
  SMS_IR_LINE_NUMBER: z.string().min(1),
  SMS_IR_OTP_TEMPLATE_ID: z.string().min(1),

  // Zarinpal (online payment gateway)
  ZARINPAL_MERCHANT_ID: z.string().min(1),
  // "sandbox" hits sandbox.zarinpal.com (no real transaction, safe for
  // testing) — "production" hits payment.zarinpal.com and requires a
  // real Merchant ID issued after Zarinpal's business verification.
  // Switching later is env-only, no code change (see CLAUDE.md).
  ZARINPAL_MODE: z.enum(["sandbox", "production"]).default("sandbox"),

  // Online gateway selection + Sepehr (پرداخت الکترونیک سپهر).
  // `PAYMENT_GATEWAY` درگاه فعال پرداخت‌های جدید است؛ پیش‌فرض zarinpal.
  // تغییر آن فقط env است. پرداخت‌های قدیمی با `Payment.provider` خودشان
  // Verify می‌شوند. `SEPEHR_TERMINAL_ID` فقط وقتی لازم است که
  // `PAYMENT_GATEWAY=sepehr` باشد.
  PAYMENT_GATEWAY: z.preprocess(emptyToUndefined, z.enum(["zarinpal", "sepehr"]).default("zarinpal")),
  SEPEHR_TERMINAL_ID: z.preprocess(emptyToUndefined, z.string().regex(/^\d{8}$/, "SEPEHR_TERMINAL_ID must be 8 digits").optional()),
  SEPEHR_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  SEPEHR_PAY_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),

  // Notifications (سیستم اطلاع‌رسانی درون‌برنامه‌ای)
  //
  // همه اختیاری‌اند و مقدار پیش‌فرض دارند. مقدارِ خالیِ `KEY=` در
  // `.env` به‌عنوان «تنظیم‌نشده» حساب می‌شود، نه صفر.
  //
  // `CRON_SECRET`: Vercel Cron آن را به‌صورت `Authorization: Bearer`
  // می‌فرستد. اگر تنظیم نباشد، Route کران همیشه ۵۰۳ برمی‌گرداند
  // (هرگز بدون Secret اجرا نمی‌شود).
  CRON_SECRET: z.preprocess(emptyToUndefined, z.string().min(16).optional()),
  // Separate secret for the internal cache warm-up endpoint.
  WARMUP_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  // کلیدهای امضای پوش نوتیفیکیشن. بدون هر دو، پوش خاموش و دکمه‌اش پنهان است.
  VAPID_PUBLIC_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  VAPID_PRIVATE_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  NOTIFICATION_TIMEZONE: z.preprocess(emptyToUndefined, z.string().default("Asia/Tehran")),
  SPECIAL_OFFER_NOTIFICATION_HOUR: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).max(23).default(10),
  ),
  SPECIAL_OFFER_NOTIFICATION_MINUTE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).max(59).default(0),
  ),
  COUPON_EXPIRY_REMINDER_HOURS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(168).default(24),
  ),

  // App
  //
  // Resolution order:
  // 1. NEXT_PUBLIC_APP_URL, exactly as set — if given without a
  //    protocol (e.g. someone pastes just "cms.vercel.app"), we add
  //    https:// automatically rather than failing the build.
  // 2. VERCEL_URL — Vercel sets this automatically on every
  //    deployment (including each Preview build, which gets its own
  //    unique URL), so Preview builds work without any manual value.
  // 3. http://localhost:3000 — local dev fallback.
  // Neshan Maps (نقشه، انتخاب موقعیت آدرس، Reverse Geocoding)
  //
  // عمداً NEXT_PUBLIC (نه یک متغیر Server-only مثل NESHAN_API_KEY):
  // ویجت نقشه Neshan (بر پایه Leaflet/MapLibre) برای گرفتن Tile ذاتاً
  // در مرورگر اجرا می‌شود و باید مستقیماً به این Key دسترسی داشته
  // باشد؛ Proxy کردن هر درخواست Tile از سرور عملاً غیرقابل قبول است،
  // چون هر Pan/Zoom چند ده درخواست
  // موازی می‌سازد و از سرورلس Vercel عبور دادنشان تأخیر و هزینه
  // غیرضروری اضافه می‌کند. مدل امنیتی Neshan برای همین دقیقاً طراحی
  // شده: Key توسط Referrer/Domain در پنل Neshan محدود می‌شود، نه با
  // مخفی نگه‌داشتن آن. دامنه‌های سایت باید در پنل Neshan مجاز باشند.
  NEXT_PUBLIC_NESHAN_API_KEY: z.string().min(1, "NEXT_PUBLIC_NESHAN_API_KEY is required"),
  // کلید جدای «سرویس‌ها»ی نشان برای تبدیل نقطه به آدرس؛ فقط سرور. بدون آن
  // نقشه کار می‌کند ولی آدرس خودکار پر نمی‌شود.
  NESHAN_SERVICE_API_KEY: z.preprocess(emptyToUndefined, z.string().min(10).optional()),

  NEXT_PUBLIC_APP_URL: z.preprocess((value) => {
    const raw =
      typeof value === "string" && value.trim() !== ""
        ? value.trim()
        : process.env.VERCEL_URL
          ? process.env.VERCEL_URL
          : "http://localhost:3000";
    return /^https?:\/\//.test(raw) ? raw : `https://${raw}`;
  }, z.string().url()),
}).superRefine((value, ctx) => {
  if (value.PAYMENT_GATEWAY === "sepehr" && !value.SEPEHR_TERMINAL_ID) {
    ctx.addIssue({
      code: "custom",
      path: ["SEPEHR_TERMINAL_ID"],
      message: "SEPEHR_TERMINAL_ID is required when PAYMENT_GATEWAY=sepehr",
    });
  }
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    console.error(
      "❌ Invalid environment variables:",
      parsed.error.flatten().fieldErrors,
    );
    throw new Error("Invalid environment variables. Check .env against .env.example.");
  }

  return parsed.data;
}

export const env = loadEnv();

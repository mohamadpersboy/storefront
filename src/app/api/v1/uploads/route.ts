import sharp from "sharp";
import { connectToDatabase } from "@/lib/db/connect";
import { checkReviewImageUploadEligibility } from "@/lib/reviews/service";
import { REVIEW_IMAGE_ASPECT, REVIEW_IMAGE_ASPECT_TOLERANCE } from "@/lib/reviews/constants";
import { PERMISSIONS, type Permission } from "@/lib/constants/rbac";
import { requireApiUser, requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { uploadMedia } from "@/lib/media/ftp-storage";
import { takeUploadSlot } from "@/lib/media/upload-limit";

export const runtime = "nodejs";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 64 * 1024;
const MAX_PIXELS = 40_000_000;
const UPLOAD_WINDOW_MS = 10 * 60 * 1000;
const ADMIN_UPLOADS_PER_WINDOW = 60;
const REVIEW_UPLOADS_PER_WINDOW = 10;
const TARGETS: Record<string, { folder: string; permission: Permission }> = {
  "product-image": { folder: "products", permission: PERMISSIONS.PRODUCTS_CREATE },
  "bank-logo": { folder: "banks", permission: PERMISSIONS.BANKS_MANAGE },
  "banner-image": { folder: "banners", permission: PERMISSIONS.SETTINGS_MANAGE },
  "category-image": { folder: "categories", permission: PERMISSIONS.CATEGORIES_CREATE },
  "brand-image": { folder: "brands", permission: PERMISSIONS.BRANDS_CREATE },
  "notification-image": { folder: "notifications", permission: PERMISSIONS.NOTIFICATIONS_MANAGE },
};

async function boundedRequest(request: Request): Promise<Request | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_REQUEST_BYTES) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REQUEST_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total),
  });
}

export async function POST(request: Request) {
  const target = request.headers.get("x-upload-target") ?? "";
  let folder: string;
  let limiterKey: string;
  let limiterMax: number;
  let authorizedProductId: string | null = null;
  if (target === "review-image") {
    const auth = await requireAuthenticatedUser();
    if (auth.response) return auth.response;
    const productId = request.headers.get("x-upload-product") ?? "";
    if (!/^[a-f\d]{24}$/i.test(productId)) return apiError("شناسه محصول نامعتبر است", { status: 422 });
    await connectToDatabase();
    const eligibility = await checkReviewImageUploadEligibility(auth.user.id, productId);
    if (!eligibility.ok) return apiError(eligibility.message, { status: eligibility.status });
    authorizedProductId = productId;
    limiterKey = `review:${auth.user.id}`;
    limiterMax = REVIEW_UPLOADS_PER_WINDOW;
    folder = `reviews-${auth.user.id.toLowerCase()}`;
  } else {
    const config = TARGETS[target];
    if (!config) return apiError("نوع آپلود نامعتبر است", { status: 422 });
    const auth = await requireApiUser(config.permission);
    if (auth.response) return auth.response;
    const guard = auth;
    folder = config.folder;
    limiterKey = `admin:${guard.user.id}`;
    limiterMax = ADMIN_UPLOADS_PER_WINDOW;
  }
  const slot = takeUploadSlot(limiterKey, limiterMax, UPLOAD_WINDOW_MS);
  if (!slot.ok) {
    const response = apiError("تعداد آپلود بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید", { status: 429 });
    response.headers.set("Retry-After", String(slot.retryAfterSeconds));
    return response;
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data;")) {
    return apiError("فرمت درخواست نامعتبر است", { status: 415 });
  }
  const bounded = await boundedRequest(request);
  if (!bounded) return apiError("حجم درخواست بیش از حد مجاز است", { status: 413 });

  let form: FormData;
  try { form = await bounded.formData(); } catch { return apiError("فایل ارسالی قابل خواندن نیست", { status: 400 }); }
  if (String(form.get("target") ?? "") !== target ||
      (authorizedProductId && String(form.get("productId") ?? "") !== authorizedProductId)) {
    return apiError("اطلاعات درخواست با سطح دسترسی هماهنگ نیست", { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return apiError("فایل تصویر ارسال نشده است", { status: 422 });
  if (file.size < 1 || file.size > MAX_FILE_BYTES) return apiError("حجم تصویر باید حداکثر ۱۰ مگابایت باشد", { status: 413 });

  let image: Buffer;
  let width: number;
  let height: number;
  let blurDataUrl: string | null = null;
  try {
    const input = Buffer.from(await file.arrayBuffer());
    const source = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error" });
    const meta = await source.metadata();
    if (!meta.width || !meta.height || !["jpeg", "png", "webp", "avif", "gif", "tiff"].includes(meta.format ?? "")) {
      return apiError("فرمت تصویر پشتیبانی نمی‌شود", { status: 422 });
    }
    const normalized = await sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    width = normalized.info.width;
    height = normalized.info.height;
    image = normalized.data;
    if (image.byteLength > MAX_FILE_BYTES) return apiError("حجم تصویر پردازش‌شده بیش از حد مجاز است", { status: 413 });
    if (target === "review-image") {
      const ratio = width / height;
      if (Math.abs(ratio - REVIEW_IMAGE_ASPECT) / REVIEW_IMAGE_ASPECT > REVIEW_IMAGE_ASPECT_TOLERANCE) {
        return apiError("نسبت تصویر باید ۳:۴ باشد", { status: 422 });
      }
    }
    if (["category-image", "brand-image", "banner-image"].includes(target)) {
      const blur = await sharp(image).resize(24, 24, { fit: "inside" }).blur(8).webp({ quality: 25 }).toBuffer();
      blurDataUrl = `data:image/webp;base64,${blur.toString("base64")}`;
    }
  } catch {
    return apiError("فایل تصویر معتبر نیست", { status: 422 });
  }

  try {
    const stored = await uploadMedia(folder, image!);
    return apiSuccess({ ...stored, width: width!, height: height!, imageBlurDataUrl: blurDataUrl });
  } catch {
    return apiError("ذخیره تصویر در فضای رسانه ناموفق بود", { status: 503 });
  }
}

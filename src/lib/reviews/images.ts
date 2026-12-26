import sharp from "sharp";
import { env } from "@/config/env";
import { buildMeshPreview } from "@/lib/media/mesh-preview";
import { mediaUrl, readMedia, removeMedia } from "@/lib/media/storage";
import {
  REVIEW_IMAGE_ASPECT,
  REVIEW_IMAGE_ASPECT_TOLERANCE,
  REVIEW_MAX_IMAGES,
} from "@/lib/reviews/constants";
import type { IReviewImage } from "@/models/Review";

export interface ReviewImageInput { url: string; publicId: string }

export function reviewImageFolderForUser(userId: string): string {
  return `reviews-${userId.toLowerCase()}`;
}

export function isAcceptableAspectRatio(width: number, height: number): boolean {
  if (!(width > 0) || !(height > 0)) return false;
  const ratio = width / height;
  return Math.abs(ratio - REVIEW_IMAGE_ASPECT) / REVIEW_IMAGE_ASPECT <= REVIEW_IMAGE_ASPECT_TOLERANCE;
}

export function checkImageUrlShape(input: ReviewImageInput, userId: string): string | null {
  let url: URL;
  try { url = new URL(input.url); } catch { return "آدرس تصویر نامعتبر است"; }
  const base = new URL(env.MEDIA_PUBLIC_BASE_URL);
  if (url.protocol !== "https:" || url.host !== base.host || url.search || url.hash || url.username || url.password) {
    return "تصویر باید از آپلودر سایت باشد";
  }
  let pathId: string;
  try { pathId = decodeURIComponent(url.pathname.slice(base.pathname.replace(/\/$/, "").length + 1)); }
  catch { return "آدرس تصویر نامعتبر است"; }
  if (input.url !== mediaUrl(input.publicId) || pathId !== input.publicId || !input.publicId.startsWith(`${reviewImageFolderForUser(userId)}/`) ||
      !/^[a-f0-9-]+\.webp$/.test(input.publicId.split("/").at(-1) ?? "")) {
    return "تصویر باید توسط خود شما و برای نظر آپلود شده باشد";
  }
  return null;
}

export type ImageValidationResult =
  | { ok: true; images: IReviewImage[] }
  | { ok: false; message: string };

export async function validateReviewImages(
  inputs: ReviewImageInput[],
  userId: string,
): Promise<ImageValidationResult> {
  if (inputs.length === 0) return { ok: true, images: [] };
  if (inputs.length > REVIEW_MAX_IMAGES) return { ok: false, message: `حداکثر ${REVIEW_MAX_IMAGES} تصویر مجاز است` };
  if (new Set(inputs.map((image) => image.publicId)).size !== inputs.length) {
    return { ok: false, message: "تصویر تکراری ارسال شده است" };
  }

  const images: IReviewImage[] = [];
  for (const input of inputs) {
    const shapeError = checkImageUrlShape(input, userId);
    if (shapeError) return { ok: false, message: shapeError };
    const bytes = await readMedia(input.publicId, 10 * 1024 * 1024).catch(() => null);
    if (!bytes || input.url !== mediaUrl(input.publicId)) return { ok: false, message: "تصویر معتبر نیست" };
    try {
      const { width, height, format } = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
      if (format !== "webp" || !width || !height || !isAcceptableAspectRatio(width, height)) {
        return { ok: false, message: "نسبت تصویر باید ۳:۴ باشد" };
      }
      images.push({
        url: input.url,
        publicId: input.publicId,
        width,
        height,
        // از فایل ذخیره‌شده ساخته می‌شود، نه از مقدار ارسالی مرورگر.
        blurDataUrl: await buildMeshPreview(bytes),
      });
    } catch { return { ok: false, message: "تصویر معتبر نیست" }; }
  }
  return { ok: true, images };
}

export async function cleanupReviewImages(publicIds: string[]): Promise<void> {
  await Promise.allSettled(publicIds.map((id) => removeMedia(id)));
}

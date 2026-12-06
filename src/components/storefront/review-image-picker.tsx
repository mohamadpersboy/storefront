"use client";

import { getOverlayRoot } from "@/lib/storefront/overlay-root";
import { useRef, useState } from "react";
import Image from "next/image";
import { createPortal } from "react-dom";
import { ImageCropModal } from "@/components/products/image-crop-modal";
import {
  REVIEW_MAX_IMAGES,
  REVIEW_IMAGE_ASPECT,
} from "@/lib/reviews/constants";
import { mapReviewImageUploadError } from "@/lib/storefront/review-form-messages";
import type { ReviewFormImage } from "@/lib/storefront/review-form";
import { toPersianDigits } from "@/lib/utils/format";
import { uploadImage } from "@/lib/media/upload-client";

class UploadError extends Error {
  constructor(public status: number | null) {
    super("upload");
  }
}

async function uploadReviewImage(
  blob: Blob,
  productId: string,
): Promise<ReviewFormImage> {
  try {
    const uploaded = await uploadImage(blob, "review-image", productId);
    return { url: uploaded.url, publicId: uploaded.publicId };
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status?: unknown }).status) || null
      : null;
    throw new UploadError(status);
  }
}

/**
 * انتخاب تا ۲ تصویر با برش ۳:۴ و آپلود به فضای رسانه. تصویر قبل
 * از ثبت نظر قابل حذف است؛ خطای آپلود تصاویر قبلی را نگه می‌دارد.
 */
export function ReviewImagePicker({
  productId,
  images,
  onChange,
  disabled,
}: {
  productId: string;
  images: ReviewFormImage[];
  onChange: (images: ReviewFormImage[]) => void;
  disabled?: boolean;
}) {
  const [pendingSrc, setPendingSrc] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const full = images.length >= REVIEW_MAX_IMAGES;

  function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("فقط فایل تصویر مجاز است.");
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => setPendingSrc(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function handleCropped(blob: Blob) {
    setPendingSrc(null);
    setUploading(true);
    setError(null);
    try {
      const image = await uploadReviewImage(blob, productId);
      onChange([...images, image]);
    } catch (err) {
      setError(
        mapReviewImageUploadError(
          err instanceof UploadError ? err.status : null,
        ),
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {images.map((img, index) => (
          <div key={img.publicId} className="flex flex-col items-center gap-1">
            <div className="relative h-24 w-[4.5rem] overflow-hidden rounded-lg bg-gray-100">
              <Image
                src={img.url}
                alt={`تصویر نظر ${toPersianDigits(index + 1)}`}
                fill
                sizes="72px"
                className="object-cover"
              />
            </div>
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={() =>
                onChange(images.filter((i) => i.publicId !== img.publicId))
              }
              className="text-xs text-red-600 disabled:opacity-50"
            >
              حذف تصویر
            </button>
          </div>
        ))}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFile}
      />
      <button
        type="button"
        disabled={disabled || uploading || full}
        onClick={() => inputRef.current?.click()}
        className="h-10 w-max rounded-xl border border-gray-200 px-4 text-sm text-[var(--sf-ink)] disabled:opacity-50"
      >
        {uploading ? "در حال آپلود…" : "افزودن تصویر"}
      </button>
      <p className="text-xs text-gray-500">
        حداکثر {toPersianDigits(REVIEW_MAX_IMAGES)} تصویر، با نسبت ۳:۴.
        {full ? " سقف تصاویر پر شده است." : ""}
      </p>
      {error ? (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      ) : null}

      {pendingSrc && typeof document !== "undefined"
        ? createPortal(
            <ImageCropModal
              imageSrc={pendingSrc}
              aspect={REVIEW_IMAGE_ASPECT}
              onCancel={() => setPendingSrc(null)}
              onCropped={handleCropped}
            />,
            getOverlayRoot(),
          )
        : null}
    </div>
  );
}

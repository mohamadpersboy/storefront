"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { ImagePlus, Loader2, X } from "lucide-react";
import { ImageCropModal } from "@/components/products/image-crop-modal";
import { uploadImage } from "@/lib/media/upload-client";

export interface BrandImageValue {
  imageUrl: string | null;
  imagePublicId: string | null;
  imageBlurDataUrl: string | null;
}

/**
 * آپلودر تصویر اختیاری برند — مربعی (۱:۱)، دقیقاً هم‌الگو با
 * `CategoryImageUploader` (همان `ImageCropModal` با نسبت ۱:۱ و همان
 * server-generated blur placeholder)، فقط با Target متفاوت («brand-image») برای
 * Route آپلود سرور.
 */
export function BrandImageUploader({
  value,
  onChange,
}: {
  value: BrandImageValue;
  onChange: (value: BrandImageValue) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingImageSrc, setPendingImageSrc] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => setPendingImageSrc(reader.result as string);
    reader.readAsDataURL(file);
  }

  async function handleCropped(blob: Blob) {
    setPendingImageSrc(null);
    setUploading(true);
    setError(null);

    try {
      const uploaded = await uploadImage(blob, "brand-image");
      onChange({
        imageUrl: uploaded.url,
        imagePublicId: uploaded.publicId,
        imageBlurDataUrl: uploaded.imageBlurDataUrl ?? null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "آپلود تصویر ناموفق بود");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileSelect}
      />

      {value.imageUrl ? (
        <div className="flex items-center gap-3">
          <div className="relative aspect-square w-24 shrink-0 overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-subtle">
            <Image src={value.imageUrl} alt="تصویر برند" fill className="object-cover" />
          </div>
          <button
            type="button"
            onClick={() => onChange({ imageUrl: null, imagePublicId: null, imageBlurDataUrl: null })}
            className="flex items-center gap-1 text-xs text-danger"
          >
            <X className="size-3.5" />
            حذف تصویر
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="flex aspect-square w-24 flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] border border-dashed border-border-strong text-muted hover:bg-surface-subtle disabled:opacity-50"
        >
          {uploading ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ImagePlus className="size-4" />
          )}
          <span className="text-[10px]">
            {uploading ? "در حال آپلود..." : "افزودن تصویر"}
          </span>
        </button>
      )}

      {error ? <p className="text-xs text-danger">{error}</p> : null}

      {pendingImageSrc ? (
        <ImageCropModal
          imageSrc={pendingImageSrc}
          aspect={1}
          aspectLabel="۱:۱ (مربعی)"
          onCancel={() => setPendingImageSrc(null)}
          onCropped={handleCropped}
        />
      ) : null}
    </div>
  );
}

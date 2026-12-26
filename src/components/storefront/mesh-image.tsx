"use client";

import { useEffect, useRef } from "react";
import Image, { type ImageProps } from "next/image";
import { cn } from "@/lib/utils/cn";

type MeshImageProps = Omit<
  ImageProps,
  "fill" | "width" | "height" | "placeholder" | "blurDataURL" | "onLoad" | "onError" | "ref"
> & {
  /** Data URL ساخته‌شده با `buildMeshPreview`؛ `null` = تصویر بدون پیش‌نمایش. */
  preview: string | null | undefined;
  /** کلاس لایه زیرین وقتی `preview` نیست. بدون آن، لایه‌ای ساخته نمی‌شود. */
  fallbackClassName?: string;
};

/**
 * تصویر فروشگاه با پیش‌نمایش mesh gradient: گرادیان همراه HTML دیده می‌شود و
 * تصویر اصلی بعد از رسیدن، نرم جای آن را می‌گیرد. والد باید `relative` و
 * `overflow-hidden` باشد.
 *
 * - تصویر در HTML سرور پنهان نیست؛ پس اگر قبل از اجرای JavaScript برسد، همان
 *   لحظه دیده می‌شود و منتظر Hydration نمی‌ماند.
 * - لایه گرادیان در پایان محو می‌شود تا از پشت لوگوی شفاف دیده نشود.
 */
export function MeshImage({ preview, fallbackClassName, className, alt, ...props }: MeshImageProps) {
  const imageRef = useRef<HTMLImageElement>(null);
  const layerRef = useRef<HTMLSpanElement>(null);
  const hasLayer = Boolean(preview || fallbackClassName);
  const sourceKey = typeof props.src === "string" ? props.src : undefined;

  useEffect(() => {
    const image = imageRef.current;
    if (hasLayer && image && !image.complete) image.style.opacity = "0";
  }, [hasLayer, sourceKey]);

  return (
    <>
      {hasLayer ? (
        <span
          key={`layer-${sourceKey}`}
          ref={layerRef}
          aria-hidden="true"
          data-mesh-preview={preview ? "" : undefined}
          className={cn(
            "pointer-events-none absolute inset-0 bg-[length:100%_100%] transition-opacity delay-300 duration-300 motion-reduce:transition-none",
            !preview && fallbackClassName,
          )}
          style={preview ? { backgroundImage: `url("${preview}")` } : undefined}
        />
      ) : null}
      <Image
        key={sourceKey}
        {...props}
        ref={imageRef}
        alt={alt}
        fill
        className={cn("transition-opacity duration-300 motion-reduce:transition-none", className)}
        onLoad={() => {
          if (imageRef.current) imageRef.current.style.opacity = "";
          if (layerRef.current) {
            layerRef.current.style.opacity = "0";
            // انیمیشن کلاس (مثل `animate-pulse`) روی opacity مقدم است؛ خاموش شود.
            layerRef.current.style.animation = "none";
          }
        }}
        onError={() => {
          // متن جایگزین دیده شود؛ گرادیان زیر آن می‌ماند.
          if (imageRef.current) imageRef.current.style.opacity = "";
        }}
      />
    </>
  );
}

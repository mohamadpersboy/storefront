export interface ImageFormValue {
  imageUrl: string | null;
  imagePublicId: string | null;
  imageBlurDataUrl: string | null;
}

/**
 * فیلدهای تصویری که فرم ویرایش باید بفرستد (FIX-037).
 *
 * شناسه فایل ذخیره‌شده به مرورگر داده نمی‌شود، پس فرم برای تصویری که عوض
 * نشده فقط آدرس را دارد و سرور آدرس بدون شناسه را رد می‌کند. تصویر
 * دست‌نخورده اصلاً فرستاده نمی‌شود و سرور همان قبلی را نگه می‌دارد. تصویر
 * تازه و حذف تصویر کامل فرستاده می‌شوند.
 */
export function changedImageFields(
  image: ImageFormValue,
  initialImageUrl: string | null | undefined,
): Partial<ImageFormValue> {
  const unchanged = !image.imagePublicId && image.imageUrl === (initialImageUrl ?? null);
  return unchanged ? {} : { ...image };
}

/**
 * شناسه هر اندازه (Variant) باید بعد از ویرایش محصول ثابت بماند: پیشنهاد
 * شگفت‌انگیز، سبد مشتری، قلم سفارش و تاریخچه قیمت با همین شناسه وصل‌اند.
 *
 * `id` فقط وقتی پذیرفته می‌شود که مال همین محصول باشد و تکراری نباشد؛ در
 * غیر این صورت آن ردیف یک اندازه تازه است و Mongoose شناسه‌اش را می‌سازد.
 */
export function keepVariantIds<T extends { id?: string }>(
  incoming: T[],
  existingIds: string[],
): Array<Omit<T, "id"> & { _id?: string }> {
  const available = new Set(existingIds);
  return incoming.map(({ id, ...variant }) =>
    id !== undefined && available.delete(id) ? { ...variant, _id: id } : variant,
  );
}

import { Favorite } from "@/models/Favorite";
import { Product } from "@/models/Product";

/**
 * محصول‌های فهرست مهمان (جدیدترین اول) را به علاقه‌مندی‌های کاربر اضافه
 * می‌کند. موردی که از قبل در حساب هست دست نمی‌خورد و جایش در فهرست عوض
 * نمی‌شود؛ محصول حذف‌شده یا منتشرنشده کنار گذاشته می‌شود. اجرای دوباره یا
 * هم‌زمان تکراری نمی‌سازد (Index یکتای `{user, product}`).
 */
export async function mergeFavorites(
  userId: string,
  productIds: string[],
  now = Date.now(),
): Promise<{ added: number }> {
  const uniqueIds = [...new Set(productIds.map((id) => id.toLowerCase()))];
  const products = await Product.find({ _id: { $in: uniqueIds }, status: "published", deletedAt: null })
    .select("_id")
    .lean();
  const available = new Set(products.map((p) => String(p._id)));
  const docs = uniqueIds
    .filter((id) => available.has(id))
    // هر مورد یک میلی‌ثانیه قدیمی‌تر از قبلی، تا ترتیب فهرست مهمان حفظ شود.
    .map((product, index) => ({ user: userId, product, createdAt: new Date(now - index) }));
  if (docs.length === 0) return { added: 0 };

  const existing = await Favorite.find({ user: userId, product: { $in: docs.map((d) => d.product) } })
    .select("product")
    .lean();
  const owned = new Set(existing.map((f) => String(f.product)));
  const missing = docs.filter((d) => !owned.has(d.product));
  if (missing.length === 0) return { added: 0 };

  try {
    const inserted = await Favorite.insertMany(missing, { ordered: false });
    return { added: inserted.length };
  } catch (error) {
    // درخواست هم‌زمان همان محصول را زودتر ثبت کرده؛ نتیجه همان است که می‌خواستیم.
    const { code, writeErrors } = error as { code?: number; writeErrors?: { code?: number; err?: { code?: number } }[] };
    const onlyDuplicates = writeErrors?.length
      ? writeErrors.every((w) => (w.code ?? w.err?.code) === 11000)
      : code === 11000;
    if (!onlyDuplicates) throw error;
    return { added: missing.length - (writeErrors?.length ?? 1) };
  }
}

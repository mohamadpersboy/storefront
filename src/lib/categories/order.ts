import type { Types } from "mongoose";
import { Category } from "@/models/Category";

/**
 * ترتیب نمایش دسته‌ها فقط با فلش‌های پنل تعیین می‌شود (FIX-040): هر دسته بین
 * دسته‌های هم‌والد خودش جابه‌جا می‌شود. هیچ فرمی `sortOrder` نمی‌فرستد.
 */
const SIBLING_ORDER = { sortOrder: 1, createdAt: 1, _id: 1 } as const;

export async function listCategories() {
  const categories = await Category.find().sort(SIBLING_ORDER).lean();
  return categories.map((c) => ({
    id: String(c._id),
    name: c.name,
    slug: c.slug,
    parentId: c.parentId ? String(c.parentId) : null,
    isActive: c.isActive,
    sortOrder: c.sortOrder,
    imageUrl: c.imageUrl,
    imageBlurDataUrl: c.imageBlurDataUrl,
    showOnHomepage: c.showOnHomepage,
  }));
}

/** دسته تازه یا دسته‌ای که والدش عوض شده، آخر دسته‌های هم‌والد می‌آید. */
export async function nextSortOrder(parentId: Types.ObjectId | string | null): Promise<number> {
  const last = await Category.findOne({ parentId }).sort({ sortOrder: -1 }).select("sortOrder").lean();
  return last ? (last.sortOrder ?? 0) + 1 : 0;
}

/**
 * ترتیب تازه دسته‌های یک والد. شناسه‌ای که زیر این والد نیست نادیده گرفته
 * می‌شود و دسته‌ای که در فهرست نیامده (مثلاً تازه ساخته شده) آخر می‌ماند.
 */
export async function reorderCategories(parentId: string | null, categoryIds: string[]): Promise<void> {
  const siblings = await Category.find({ parentId }).sort(SIBLING_ORDER).select("_id").lean();
  const current = siblings.map((c) => String(c._id));
  const requested = categoryIds.filter((id) => current.includes(id));
  const ordered = [...requested, ...current.filter((id) => !requested.includes(id))];
  if (ordered.length === 0) return;

  await Category.bulkWrite(
    ordered.map((id, sortOrder) => ({
      updateOne: { filter: { _id: id, parentId }, update: { $set: { sortOrder } } },
    })),
  );
}

import { FavoritesSkeleton } from "@/components/storefront/favorites-skeleton";

/**
 * Skeleton صفحه «علاقه‌مندی‌ها» — بعد از تغییر کارت‌ها به افقی، شکل
 * Skeleton هم عوض شد تا ساختار واقعی جدید (عکس مربعی راست + دو خط
 * متن + ردیف قیمت چپ) را منعکس کند (بند «Skeleton System» بخش ۶
 * CLAUDE.md: نه Generic).
 */
export default function FavoritesLoading() {
  return (
    <div>
      <div className="sticky top-0 z-40 border-b border-black/5 bg-white/75 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <div className="h-4 w-24 animate-pulse rounded bg-gray-200" />
          <div className="h-11 w-11 animate-pulse rounded-full bg-gray-100" />
        </div>
      </div>

      <div className="px-4 py-4 tab:px-6">
        <FavoritesSkeleton />
      </div>
    </div>
  );
}

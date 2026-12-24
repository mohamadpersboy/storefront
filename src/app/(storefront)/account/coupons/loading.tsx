/**
 * Skeleton صفحه «کدهای تخفیف من» — چند کارت هم‌ساختار با
 * `CouponCard` (بند «Skeleton System» بخش ۶ CLAUDE.md).
 */
export default function CouponsLoading() {
  return (
    <div>
      <div className="sticky top-0 z-40 border-b border-black/5 bg-white/75 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <div className="h-4 w-28 animate-pulse rounded bg-gray-200" />
          <div className="h-11 w-11 animate-pulse rounded-full bg-gray-100" />
        </div>
      </div>

      <div className="px-4 py-4 tab:px-6">
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="overflow-hidden rounded-2xl bg-white">
              <div className="h-[72px] animate-pulse bg-gray-200" />
              <div className="space-y-4 p-5">
                <div className="mx-auto h-5 w-32 animate-pulse rounded bg-gray-200" />
                <div className="h-20 animate-pulse rounded bg-gray-100" />
                <div className="h-[42px] animate-pulse rounded-xl bg-gray-100" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

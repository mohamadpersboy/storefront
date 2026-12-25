/** جای خالی کارت‌های علاقه‌مندی تا رسیدن داده (صفحه و فهرست مهمان). */
export function FavoritesSkeleton() {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          className="flex gap-3 rounded-[var(--radius-lg)] border border-black/5 bg-white p-3"
        >
          <div className="size-24 shrink-0 animate-pulse rounded-[var(--radius-md)] bg-gray-200" />
          <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
            <div className="space-y-2">
              <div className="h-3 w-full animate-pulse rounded bg-gray-200" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-gray-200" />
            </div>
            <div className="h-4 w-16 animate-pulse self-end rounded bg-gray-200" />
          </div>
        </div>
      ))}
    </div>
  );
}

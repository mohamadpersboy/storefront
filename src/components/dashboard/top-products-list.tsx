import { Package } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { TopProductRow } from "@/lib/dashboard/overview";
import { formatToman, toPersianDigits } from "@/lib/utils/format";

export function TopProductsList({ products }: { products: TopProductRow[] }) {
  if (products.length === 0) {
    return (
      <EmptyState
        icon={Package}
        title="این ماه فروشی ثبت نشده"
        description="بعد از اولین پرداخت موفق، محصولات پرفروش اینجا می‌آیند."
      />
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border">
      {products.map((product, index) => (
        <li key={product.id} className="flex items-center gap-3 px-5 py-3">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-surface-subtle text-xs font-medium text-muted">
            {toPersianDigits(index + 1)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">
              {product.title}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {toPersianDigits(product.sold)} عدد
            </p>
          </div>
          <span className="shrink-0 text-sm font-medium tabular-nums text-foreground/80">
            {formatToman(product.revenue)}
          </span>
        </li>
      ))}
    </ul>
  );
}

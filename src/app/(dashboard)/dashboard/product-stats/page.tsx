import Link from "next/link";
import { redirect } from "next/navigation";
import { InsightLists } from "@/components/product-stats/insight-lists";
import { ProductStatsList } from "@/components/product-stats/product-stats-list";
import { Card, CardHeader } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/current-user";
import { PERMISSIONS, roleHasPermission } from "@/lib/constants/rbac";
import { formatTehranDate, formatTehranDateTime } from "@/lib/dashboard/tehran-period";
import { findLowSales, findWantedOutOfStock } from "@/lib/product-stats/insights";
import { getProductStatsReport } from "@/lib/product-stats/report";
import { parseStatRange, STAT_RANGES } from "@/lib/product-stats/types";
import { cn } from "@/lib/utils/cn";
import { toPersianDigits } from "@/lib/utils/format";

/** آمار محصولات (FIX-024): چه دیده، خواسته و خریده شده، جدا برای هر اندازه. */
export default async function ProductStatsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user || !roleHasPermission(user.role, PERMISSIONS.DASHBOARD_READ)) redirect("/dashboard");

  const range = parseStatRange((await searchParams).days);
  const { products, from, recordedSince } = await getProductStatsReport(range);

  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">از {formatTehranDate(from)} تا امروز</p>
          <nav aria-label="بازه آمار" className="flex gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-1">
            {STAT_RANGES.map((days) => (
              <Link
                key={days}
                href={`/dashboard/product-stats?days=${days}`}
                aria-current={days === range ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center rounded-[var(--radius-sm)] px-4 text-sm font-medium",
                  days === range ? "bg-primary-soft text-primary" : "text-muted hover:text-foreground",
                )}
              >
                {toPersianDigits(days)} روز
              </Link>
            ))}
          </nav>
        </div>
        <p className="text-xs leading-6 text-muted">
          {recordedSince
            ? `بازدید، انتخاب اندازه و افزودن به سبد از ${formatTehranDateTime(recordedSince)} ثبت می‌شود.`
            : "هنوز هیچ بازدید یا سبدی ثبت نشده است."}{" "}
          قبل از آن عددی وجود ندارد. خرید یعنی سفارشی که پولش رسیده و لغو یا مرجوع نشده است؛ پرداخت آزمایشی هم
          شمرده می‌شود.
        </p>
      </div>

      <InsightLists lowSales={findLowSales(products)} wanted={findWantedOutOfStock(products)} />

      <Card>
        <CardHeader title="همه محصولات" description="برای دیدن هر اندازه، روی محصول بزنید. «انتخاب» یعنی مشتری خودش آن اندازه را زده است؛ اندازه‌ای که از اول باز است، بدون زدن شمرده نمی‌شود." />
        <ProductStatsList products={products} />
      </Card>
    </div>
  );
}

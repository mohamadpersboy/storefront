import {
  ShoppingCart,
  Users,
  Package,
  PackageX,
  Sparkles,
  Wallet,
  CalendarClock,
  CalendarDays,
} from "lucide-react";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { SalesTrendChart } from "@/components/dashboard/sales-trend-chart";
import { OrderStatusBreakdown } from "@/components/dashboard/order-status-breakdown";
import { RecentOrdersTable } from "@/components/dashboard/recent-orders-table";
import { TopProductsList } from "@/components/dashboard/top-products-list";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { getDashboardOverview } from "@/lib/dashboard/overview";
import { formatToman, toPersianDigits } from "@/lib/utils/format";

export default async function DashboardOverviewPage() {
  const overview = await getDashboardOverview();

  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          label="فروش امروز"
          value={formatToman(overview.todaySales)}
          icon={Wallet}
        />
        <KpiCard
          label="فروش این ماه"
          value={formatToman(overview.monthSales)}
          icon={Wallet}
        />
        <KpiCard
          label="تعداد سفارش‌ها"
          value={toPersianDigits(overview.ordersCount)}
          icon={ShoppingCart}
        />
        <KpiCard
          label="در انتظار بررسی"
          value={toPersianDigits(overview.pendingOrders)}
          icon={CalendarClock}
          tone="warning"
        />
        <KpiCard
          label="تعداد مشتریان"
          value={toPersianDigits(overview.customersCount)}
          icon={Users}
        />
        <KpiCard
          label="تعداد محصولات"
          value={toPersianDigits(overview.productsCount)}
          icon={Package}
        />
        <KpiCard
          label="محصولات ناموجود"
          value={toPersianDigits(overview.outOfStockProducts)}
          icon={PackageX}
          tone="danger"
        />
        <KpiCard
          label="تخفیف شگفت‌انگیز فعال"
          value={toPersianDigits(overview.activeAmazingOffers)}
          icon={Sparkles}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
        <Card className="lg:col-span-2">
          <CardHeader
            title="روند فروش هفته اخیر"
            description="پول دریافت‌شده در هر روز"
          />
          <CardContent>
            <SalesTrendChart data={overview.salesTrend} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="توزیع وضعیت سفارش‌ها" />
          <CardContent>
            <OrderStatusBreakdown data={overview.orderStatusCounts} />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
        <Card className="lg:col-span-2">
          <CardHeader
            title="سفارش‌های اخیر"
            description="آخرین سفارش‌های ثبت‌شده در فروشگاه"
          />
          <RecentOrdersTable orders={overview.recentOrders} />
        </Card>

        <Card>
          <CardHeader
            title="پرفروش‌ترین محصولات"
            action={
              <span className="flex items-center gap-1 text-xs text-primary">
                <CalendarDays className="size-3.5" />
                این ماه
              </span>
            }
          />
          <TopProductsList products={overview.topProducts} />
        </Card>
      </div>
    </div>
  );
}

import { orderStatusLabels } from "@/components/orders/order-status-badge";
import type { OrderStatus } from "@/lib/constants/order-status";
import { toPersianDigits } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

const barClasses: Record<OrderStatus, string> = {
  pending: "bg-amber-500",
  confirmed: "bg-primary",
  processing: "bg-primary",
  ready_to_ship: "bg-primary",
  shipped: "bg-zinc-400",
  delivered: "bg-green-500",
  cancelled: "bg-red-500",
  returned: "bg-red-500",
};

export function OrderStatusBreakdown({
  data,
}: {
  data: Array<{ status: OrderStatus; value: number }>;
}) {
  const total = data.reduce((sum, item) => sum + item.value, 0);

  return (
    <div className="flex flex-col gap-3">
      {data.map((item) => {
        const percent = total > 0 ? (item.value / total) * 100 : 0;
        return (
          <div key={item.status}>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-foreground/80">{orderStatusLabels[item.status]}</span>
              <span className="tabular-nums text-muted">
                {toPersianDigits(item.value)}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
              <div
                className={cn(
                  "h-full rounded-full",
                  barClasses[item.status],
                )}
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

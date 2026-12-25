import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import {
  LOW_SALES_RATIO,
  MIN_INTEREST,
  MIN_VIEWS_FOR_LOW_SALES,
  type LowSalesInsight,
  type OutOfStockInsight,
} from "@/lib/product-stats/insights";
import { toPersianDigits } from "@/lib/utils/format";

function InsightRow({ productId, title, note, facts }: { productId: string; title: string; note?: string; facts: string }) {
  return (
    <li>
      <Link
        href={`/dashboard/products/${productId}/edit`}
        className="flex flex-col gap-1 px-5 py-3 hover:bg-surface-subtle"
      >
        <span className="text-sm font-medium text-foreground">
          {title}
          {note ? <span className="font-normal text-muted"> ({note})</span> : null}
        </span>
        <span className="text-xs text-muted">{facts}</span>
      </Link>
    </li>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="px-5 py-6 text-center text-sm text-muted">{children}</p>
);

export function InsightLists({ lowSales, wanted }: { lowSales: LowSalesInsight[]; wanted: OutOfStockInsight[] }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
      <Card>
        <CardHeader
          title="زیاد دیده شده ولی کم خریده شده"
          description={`محصول موجود با بازدید بالاتر از میانگین (حداقل ${toPersianDigits(MIN_VIEWS_FOR_LOW_SALES)}) و خرید حداکثر ٪${toPersianDigits(LOW_SALES_RATIO * 100)} بازدید.`}
        />
        {lowSales.length === 0 ? (
          <Empty>در این بازه محصولی با این شرط نیست.</Empty>
        ) : (
          <ul className="divide-y divide-border">
            {lowSales.map((item) => (
              <InsightRow
                key={item.productId}
                productId={item.productId}
                title={item.title}
                facts={toPersianDigits(`${item.views} بازدید، ${item.purchases} خرید`)}
              />
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader
          title="پرطرفدار ولی ناموجود"
          description={`محصول یا اندازه‌ای که موجودی ندارد ولی حداقل ${toPersianDigits(MIN_INTEREST)} بار خواسته شده است.`}
        />
        {wanted.length === 0 ? (
          <Empty>در این بازه محصولی با این شرط نیست.</Empty>
        ) : (
          <ul className="divide-y divide-border">
            {wanted.map((item) => (
              <InsightRow
                key={item.id}
                productId={item.productId}
                title={item.title}
                note={item.sizeLabel ?? "همه اندازه‌ها"}
                facts={toPersianDigits(
                  `${item.favorites} علاقه‌مندی، ${item.cartAdds} افزودن به سبد، ${item.views} ${item.sizeLabel ? "بار انتخاب" : "بازدید"}`,
                )}
              />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

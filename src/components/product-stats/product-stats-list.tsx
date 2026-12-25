"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, Package } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import {
  filterAndSortProducts,
  STAT_SORT_OPTIONS,
  type StatSort,
} from "@/lib/product-stats/list-view";
import type { ProductStatRow, SizeStatRow } from "@/lib/product-stats/types";
import { cn } from "@/lib/utils/cn";
import { toPersianDigits } from "@/lib/utils/format";

const PAGE_SIZE = 20;

const STATUS_LABELS: Partial<Record<ProductStatRow["status"], string>> = {
  draft: "پیش‌نویس",
  archived: "آرشیو",
  deleted: "حذف‌شده",
};

/** داخل دکمه هم می‌آید، پس فقط `span` دارد. */
function Metrics({ items }: { items: Array<{ label: string; value: number | null; alert?: boolean }> }) {
  return (
    <span className="grid w-full grid-cols-5 gap-1 lg:w-[30rem] lg:shrink-0">
      {items.map((item) => (
        <span key={item.label} className="flex flex-col items-center gap-0.5 text-center">
          <span className="text-[11px] text-muted">{item.label}</span>
          <span
            className={cn(
              "text-sm font-semibold",
              item.alert ? "text-red-700" : item.value ? "text-foreground" : "text-muted",
            )}
          >
            {item.value === null ? "—" : toPersianDigits(item.value)}
          </span>
        </span>
      ))}
    </span>
  );
}

function SizeRow({ size }: { size: SizeStatRow }) {
  return (
    <li className="flex flex-col gap-2 py-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-foreground">
          <span className="font-medium">{size.label}</span>
          {size.color ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <span
                className="size-3 rounded-full border border-border"
                style={{ backgroundColor: size.color.hexCode }}
                aria-hidden="true"
              />
              {size.color.name}
            </span>
          ) : null}
          {size.stock !== null && !size.isActive ? <Badge>غیرفعال</Badge> : null}
        </p>
        {size.details ? <p className="mt-0.5 text-xs text-muted">{size.details}</p> : null}
      </div>
      <Metrics
        items={[
          { label: "انتخاب", value: size.views },
          { label: "علاقه‌مندی", value: size.favorites },
          { label: "سبد", value: size.cartAdds },
          { label: "خرید", value: size.purchases },
          { label: "موجودی", value: size.stock, alert: size.stock === 0 },
        ]}
      />
    </li>
  );
}

function ProductRow({ product }: { product: ProductStatRow }) {
  const [open, setOpen] = useState(false);
  const panelId = `product-stats-${product.id}`;
  const statusLabel = STATUS_LABELS[product.status];
  const withoutSize = product.favorites - product.sizes.reduce((sum, size) => sum + size.favorites, 0);

  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full flex-col gap-3 px-4 py-4 text-start hover:bg-surface-subtle sm:px-5 lg:flex-row lg:items-center lg:gap-4"
      >
        <span className="flex min-w-0 flex-1 items-center gap-3 max-lg:w-full">
          <span className="relative h-14 w-[42px] shrink-0 overflow-hidden rounded-[var(--radius-sm)] bg-surface-subtle">
            {product.imageUrl ? (
              <Image src={product.imageUrl} alt="" fill sizes="42px" className="object-cover" />
            ) : null}
          </span>
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm font-medium text-foreground">
            {product.title}
            {statusLabel ? <Badge>{statusLabel}</Badge> : null}
          </span>
          <ChevronDown
            className={cn("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")}
            aria-hidden="true"
          />
        </span>
        <Metrics
          items={[
            { label: "بازدید", value: product.views },
            { label: "علاقه‌مندی", value: product.favorites },
            { label: "سبد", value: product.cartAdds },
            { label: "خرید", value: product.purchases },
            { label: "موجودی", value: product.stock, alert: product.stock === 0 },
          ]}
        />
      </button>
      {open ? (
        <div id={panelId} className="border-t border-border bg-surface-subtle px-4 sm:px-5">
          <ul className="divide-y divide-border">
            {product.sizes.map((size) => (
              <SizeRow key={size.id} size={size} />
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3 text-xs text-muted">
            <span>
              {withoutSize > 0
                ? `${toPersianDigits(withoutSize)} علاقه‌مندی، قبل از شروع ثبت بوده و اندازه ندارد.`
                : null}
            </span>
            {product.status !== "deleted" ? (
              <Link href={`/dashboard/products/${product.id}/edit`} className="font-medium text-primary">
                ویرایش محصول
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function ProductStatsList({ products }: { products: ProductStatRow[] }) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<StatSort>("views");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const visible = filterAndSortProducts(products, search, sort);

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:px-5">
        <Input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setLimit(PAGE_SIZE);
          }}
          placeholder="جستجوی نام محصول"
          aria-label="جستجوی نام محصول"
          className="sm:flex-1"
        />
        <Combobox
          value={sort}
          onChange={(value) => setSort(value as StatSort)}
          options={STAT_SORT_OPTIONS}
          className="sm:w-56"
        />
      </div>
      {visible.length === 0 ? (
        <EmptyState icon={Package} title={search ? "محصولی با این نام نیست" : "هنوز محصول منتشرشده‌ای نیست"} />
      ) : (
        <ul className="divide-y divide-border">
          {visible.slice(0, limit).map((product) => (
            <ProductRow key={product.id} product={product} />
          ))}
        </ul>
      )}
      {visible.length > limit ? (
        <div className="border-t border-border p-4 text-center">
          <Button variant="secondary" onClick={() => setLimit((value) => value + PAGE_SIZE)}>
            نمایش بیشتر
          </Button>
        </div>
      ) : null}
    </>
  );
}

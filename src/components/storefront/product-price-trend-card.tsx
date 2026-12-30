"use client";

import { useId, useState, type PointerEvent } from "react";
import { ChartLine, ChevronDown } from "lucide-react";

import type { PriceChartData } from "@/lib/price-history/view";
import { cn } from "@/lib/utils/cn";
import { formatNumber, TOMAN_GLYPH } from "@/lib/utils/format";

type ProductPriceTrendCardProps = {
  unit: string;
  /** `null` = خواندن تاریخچه شکست خورد. کارت پنهان نمی‌شود (تصمیم مالک). */
  data: PriceChartData | null;
  open: boolean;
  onToggle: () => void;
};

/**
 * نمودار قیمت واقعی اندازه انتخاب‌شده (FIX-022): مبلغی که مشتری در هر زمان
 * می‌پرداخت، با تخفیف و شگفت‌انگیز. قیمت پله‌ای عوض می‌شود، پس خط هم پله‌ای است.
 * کارت همیشه هست ولی بسته شروع می‌شود و با زدن عنوان باز و بسته می‌شود (FIX-047).
 */
export function ProductPriceTrendCard({ unit, data, open, onToggle }: ProductPriceTrendCardProps) {
  const panelId = useId();

  return (
    <section className="px-4 pt-3 tab:mx-auto tab:max-w-md tab:px-6">
      <div className="rounded-2xl bg-white shadow-sm">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex w-full items-center gap-2 rounded-2xl p-4 text-start"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
            <ChartLine className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 text-sm font-semibold text-[var(--sf-ink)]">
            نمودار قیمت {unit}
          </span>
          <ChevronDown
            className={cn(
              "h-5 w-5 shrink-0 text-gray-400 transition-transform duration-300 motion-reduce:transition-none",
              open && "rotate-180",
            )}
            strokeWidth={1.9}
            aria-hidden="true"
          />
        </button>
        <div
          id={panelId}
          inert={!open}
          className={cn(
            "grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
            open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="px-4 pb-4">
              {data ? (
                <PriceTrend data={data} />
              ) : (
                <p className="py-6 text-center text-xs text-gray-500">
                  نمودار قیمت الان بارگذاری نشد. کمی بعد دوباره صفحه را باز کنید.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function PriceTrend({ data }: { data: PriceChartData }) {
  const [active, setActive] = useState<{ index: number; x: number } | null>(null);
  const { points, startDate, startsToday } = data;
  const last = points[points.length - 1]!;
  const highest = points.reduce((a, b) => (b.price > a.price ? b : a));
  const lowest = points.reduce((a, b) => (b.price < a.price ? b : a));
  const changed = highest.price !== lowest.price;

  const line =
    `M0 ${points[0]!.y}` +
    points.slice(1).map((p) => ` H${p.x} V${p.y}`).join("") +
    " H100";
  const shown = active ? points[active.index]! : null;

  function handlePointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.min(Math.max(((event.clientX - box.left) / box.width) * 100, 0), 100);
    const next = points.findIndex((p) => p.x > x);
    setActive({ index: next === -1 ? points.length - 1 : Math.max(next - 1, 0), x });
  }

  let summary = `قیمت این اندازه از ${startDate} تا امروز تغییر نکرده است.`;
  if (changed) summary = `قیمت این اندازه از ${startDate} ثبت شده است.`;
  else if (startsToday) summary = `ثبت قیمت این اندازه از امروز، ${startDate}، شروع شده است.`;

  return (
    <>
      <div dir="ltr">
        {changed && <PriceLabel price={highest.price} caption="بیشترین" />}
        <div
          className="relative my-1.5 h-32 touch-pan-y"
          onPointerMove={handlePointer}
          onPointerDown={handlePointer}
          onPointerLeave={() => setActive(null)}
        >
          <div className="absolute inset-x-0 top-2 border-t border-gray-100" />
          <div className="absolute inset-x-0 bottom-2 border-t border-gray-100" />
          <div className="absolute inset-y-2 right-1.5 left-0">
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="h-full w-full overflow-visible"
              role="img"
              aria-label={`${summary} قیمت امروز ${formatNumber(last.price)} تومان.`}
            >
              <path d={`${line} V100 H0 Z`} fill="var(--color-primary)" fillOpacity={0.1} />
              <path
                d={line}
                fill="none"
                stroke="var(--color-primary)"
                strokeWidth={2}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <span
              className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--color-primary)] ring-2 ring-white"
              style={{ left: "100%", top: `${last.y}%` }}
            />
            {active && shown && (
              <>
                <span
                  className="pointer-events-none absolute -inset-y-2 w-px bg-gray-300"
                  style={{ left: `${active.x}%` }}
                />
                <div
                  dir="rtl"
                  className="pointer-events-none absolute top-0 rounded-lg bg-[var(--sf-ink)] px-2.5 py-1.5 text-center text-[11px] whitespace-nowrap text-white shadow-md"
                  style={{ left: `${active.x}%`, transform: `translateX(-${active.x}%)` }}
                >
                  <span className="block font-bold">
                    {formatNumber(shown.price)} {TOMAN_GLYPH}
                  </span>
                  <span className="block opacity-80">از {shown.date}</span>
                </div>
              </>
            )}
          </div>
        </div>
        <PriceLabel
          price={changed ? lowest.price : last.price}
          caption={changed ? "کمترین" : "قیمت امروز"}
        />
        <div className="mt-2 flex justify-between text-[11px] text-gray-500">
          <span dir="rtl">{startsToday ? "" : startDate}</span>
          <span dir="rtl">امروز</span>
        </div>
      </div>

      <p className="mt-2 text-xs leading-5 text-gray-600">{summary}</p>

      {points.length > 1 && (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer py-1.5 font-medium text-[var(--color-primary)]">
            فهرست تغییرهای قیمت
          </summary>
          <ul className="mt-1 max-h-48 divide-y divide-gray-100 overflow-y-auto">
            {[...points].reverse().map((p, i) => (
              <li key={points.length - i} className="flex justify-between gap-3 py-2">
                <span className="text-gray-500">
                  {p.date}، ساعت {p.time}
                </span>
                <span className="font-semibold text-[var(--sf-ink)]">
                  {formatNumber(p.price)} {TOMAN_GLYPH}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function PriceLabel({ price, caption }: { price: number; caption: string }) {
  return (
    <p dir="rtl" className="text-[11px] text-gray-500">
      {caption}: {formatNumber(price)} {TOMAN_GLYPH}
    </p>
  );
}

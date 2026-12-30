import { Truck } from "lucide-react";

import {
  formatShipping,
  type ItemShippingMethod,
  type ShippingRules,
} from "@/lib/shipping/quote";
import { formatTomanGlyph } from "@/lib/utils/format";

type ProductShippingInfoProps = {
  method: ItemShippingMethod;
  /** `null` یعنی تنظیمات خوانده نشد؛ فقط روش ارسال نشان داده می‌شود. */
  rules: ShippingRules | null;
};

/** روش ارسال همین محصول. مبلغ نهایی ارسال برای کل سبد حساب می‌شود. */
export function ProductShippingInfo({ method, rules }: ProductShippingInfoProps) {
  const fixedCost = rules?.prepaidShippingCost ?? null;
  const text =
    method === "prepaid"
      ? fixedCost
        ? `${formatShipping("prepaid", fixedCost, formatTomanGlyph)} برای کل سفارش`
        : "پیش‌کرایه"
      : "هزینه ارسال پس‌کرایه است؛ یعنی فقط هزینه ارسال را هنگام تحویل می‌پردازید."; // FIX-048

  return (
    <section className="px-4 pt-3 tab:mx-auto tab:max-w-md tab:px-6">
      <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
          <Truck className="h-4 w-4 -scale-x-100" strokeWidth={1.9} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--sf-ink)]">روش ارسال</p>
          <p className="mt-1 text-xs leading-6 text-gray-600">{text}</p>
          {method === "postpaid" ? (
            <p className="text-xs leading-6 text-gray-600">
              مبلغ خود کالا هنگام ثبت سفارش، آنلاین پرداخت می‌شود.
            </p>
          ) : null}
          {rules?.freeShippingEnabled ? (
            <p className="text-xs leading-6 text-[var(--color-success)]">
              خرید از {formatTomanGlyph(rules.freeShippingThreshold)} به بالا، ارسال رایگان دارد.
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

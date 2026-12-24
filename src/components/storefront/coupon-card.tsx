import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatTomanGlyph, toPersianDigits } from "@/lib/utils/format";
import { formatJalali } from "@/lib/utils/jalali";
import { formatRemainingTime } from "@/lib/notifications/remaining-time";
import { CopyCodeButton } from "@/components/storefront/notification-actions";
import type { CouponCardData } from "@/lib/storefront/get-user-coupons";
import type { CouponState } from "@/lib/storefront/coupon-state";

/** رنگ شاد کارت‌ها؛ از روی خود کد انتخاب می‌شود تا رنگ هر کد ثابت بماند. */
const PALETTE = [
  { from: "#7c3aed", to: "#ec4899" },
  { from: "#0284c7", to: "#6366f1" },
  { from: "#e11d48", to: "#f97316" },
  { from: "#0f766e", to: "#0ea5e9" },
  { from: "#c026d3", to: "#6d28d9" },
  { from: "#c2410c", to: "#db2777" },
];
const MUTED = { from: "#6b7280", to: "#9ca3af" };

const STATE_LABELS: Record<CouponState, string> = {
  usable: "قابل استفاده",
  used_up: "استفاده شده",
  sold_out: "ظرفیت تمام شده",
  expired: "منقضی شده",
  not_started: "هنوز شروع نشده",
  inactive: "غیرفعال",
};

function paletteFor(code: string) {
  let sum = 0;
  for (const char of code) sum += char.charCodeAt(0);
  return PALETTE[sum % PALETTE.length];
}

function allowedUsesText(coupon: CouponCardData): string {
  if (coupon.allowedUses !== null) return `${toPersianDigits(coupon.allowedUses)} بار`;
  return coupon.hasSharedLimit ? "تا پایان ظرفیت" : "بدون محدودیت";
}

function Term({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-[var(--sf-ink)]/50">{label}</dt>
      <dd className="mt-0.5 text-xs font-bold text-[var(--sf-ink)]">{value}</dd>
    </div>
  );
}

/** کارت بلیت‌مانند یک کد تخفیف: نوار رنگی بالا، شرایط، کپی و سفارش‌ها. */
export function CouponCard({ coupon, now }: { coupon: CouponCardData; now: number }) {
  const usable = coupon.state === "usable";
  const color = usable ? paletteFor(coupon.code) : MUTED;
  const usedText = coupon.usedCount > 0 ? `${toPersianDigits(coupon.usedCount)} بار` : "استفاده نشده";

  return (
    <article
      aria-label={`کد تخفیف ${coupon.code}`}
      className="overflow-hidden rounded-2xl bg-white shadow-[0_6px_20px_-10px_rgba(3,23,37,0.25)]"
    >
      <header
        className="relative overflow-hidden px-5 py-4 text-white"
        style={{ background: `linear-gradient(to left, ${color.from}, ${color.to})` }}
      >
        <span aria-hidden="true" className="absolute -left-6 -top-10 size-28 rounded-full bg-white/10" />
        <span aria-hidden="true" className="absolute -bottom-12 left-16 size-24 rounded-full bg-white/10" />
        <div className="relative flex items-center justify-between gap-3">
          <p className="flex items-baseline gap-1.5">
            <span className="text-3xl font-bold">{toPersianDigits(coupon.discountPercentage)}٪</span>
            <span className="text-sm font-medium">تخفیف</span>
          </p>
          <div className="flex flex-col items-end gap-1.5 text-[11px] font-medium">
            <span className="rounded-full bg-white/25 px-2.5 py-0.5">{STATE_LABELS[coupon.state]}</span>
            {coupon.isPrivate && <span>مخصوص شما</span>}
          </div>
        </div>
      </header>

      {/* بریدگی بلیت */}
      <div aria-hidden="true" className="relative h-0">
        <span className="absolute -right-2.5 -top-2.5 size-5 rounded-full bg-gray-100" />
        <span className="absolute -left-2.5 -top-2.5 size-5 rounded-full bg-gray-100" />
        <span className="absolute inset-x-5 top-0 border-t-2 border-dashed border-gray-200" />
      </div>

      <div className="space-y-4 px-5 pb-5 pt-5">
        <p
          dir="ltr"
          className={cn(
            "break-all text-center text-lg font-bold tracking-[0.15em]",
            usable ? "text-[var(--sf-ink)]" : "text-[var(--sf-ink)]/50",
          )}
        >
          {coupon.code}
        </p>

        {coupon.termsUnknown ? (
          <p className="text-center text-xs text-[var(--sf-ink)]/50">این کد دیگر در فروشگاه وجود ندارد.</p>
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Term
              label="حداکثر تخفیف"
              value={coupon.maxDiscountAmount === null ? "بدون سقف" : formatTomanGlyph(coupon.maxDiscountAmount)}
            />
            <Term
              label="حداقل خرید"
              value={coupon.minOrderAmount > 0 ? formatTomanGlyph(coupon.minOrderAmount) : "ندارد"}
            />
            <Term label="دفعات مجاز" value={allowedUsesText(coupon)} />
            <Term label="استفاده شما" value={usedText} />
            {coupon.expiresAt && (
              <Term
                label="اعتبار تا"
                value={formatJalali(coupon.expiresAt)}
              />
            )}
            {coupon.expiresAt && usable && (
              <Term label="زمان باقی‌مانده" value={formatRemainingTime(Date.parse(coupon.expiresAt) - now)} />
            )}
          </dl>
        )}

        <CopyCodeButton code={coupon.code} disabled={!usable} disabledLabel={STATE_LABELS[coupon.state]} />

        {coupon.orders.length > 0 && (
          <ul className="space-y-1 border-t border-gray-100 pt-3">
            {coupon.orders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/orders/${order.id}`}
                  className="flex min-h-10 items-center justify-between gap-2 rounded-lg px-2 text-xs active:bg-gray-50"
                >
                  <span className="font-medium text-[var(--color-primary)]">
                    سفارش {toPersianDigits(order.orderNumber)}
                  </span>
                  <span className="flex items-center gap-1 text-[var(--sf-ink)]/60">
                    {formatTomanGlyph(order.discountAmount)} تخفیف
                    <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

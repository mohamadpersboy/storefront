import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { formatTomanGlyph, toPersianDigits } from "@/lib/utils/format";
import { formatJalali } from "@/lib/utils/jalali";
import { formatRemainingTime } from "@/lib/notifications/remaining-time";
import { CouponCodeChip } from "@/components/storefront/coupon-code-chip";
import type { CouponCardData } from "@/lib/storefront/get-user-coupons";
import type { CouponState } from "@/lib/storefront/coupon-state";

/** رنگ حاشیه و عنوان؛ از روی خود کد انتخاب می‌شود تا رنگ هر کد ثابت بماند. */
const PALETTE = ["#7c3aed", "#0369a1", "#e11d48", "#0f766e", "#a21caf", "#c2410c"];
const MUTED = "#9ca3af";

const STATE_LABELS: Record<CouponState, string> = {
  usable: "قابل استفاده",
  used_up: "استفاده شده",
  sold_out: "ظرفیت تمام شده",
  expired: "منقضی شده",
  not_started: "هنوز شروع نشده",
  inactive: "غیرفعال",
};

function colorFor(code: string) {
  let sum = 0;
  for (const char of code) sum += char.charCodeAt(0);
  return PALETTE[sum % PALETTE.length];
}

function usageText(coupon: CouponCardData): string {
  const used = toPersianDigits(coupon.usedCount);
  if (coupon.allowedUses !== null) {
    const allowed = toPersianDigits(coupon.allowedUses);
    return coupon.usedCount > 0 ? `${used} از ${allowed} بار استفاده شده` : `${allowed} بار قابل استفاده`;
  }
  if (coupon.usedCount > 0) return `${used} بار استفاده شده`;
  return coupon.hasSharedLimit ? "تا پایان ظرفیت" : "بدون محدودیت دفعات";
}

/** بریدگی نیم‌دایرهٔ بلیت روی لبهٔ بالا یا پایین، هم‌رنگ حاشیهٔ کارت. */
function Notch({ edge, color }: { edge: "top" | "bottom"; color: string }) {
  return (
    <span
      aria-hidden="true"
      className="absolute -left-2 size-4 rounded-full border-[1.5px] bg-gray-100"
      style={{
        borderColor: color,
        [edge]: -9,
        clipPath: edge === "top" ? "inset(7px 0 0 0)" : "inset(0 0 7px 0)",
      }}
    />
  );
}

/** بلیت فشردهٔ یک کد تخفیف: ته‌بلیت درصد، شرایط، و کد همراه دکمهٔ کپی. */
export function CouponCard({ coupon, now }: { coupon: CouponCardData; now: number }) {
  const usable = coupon.state === "usable";
  const color = usable ? colorFor(coupon.code) : MUTED;

  return (
    <article
      aria-label={`کد تخفیف ${coupon.code}`}
      className="rounded-xl border-[1.5px] bg-white"
      style={{ borderColor: color }}
    >
      <div className="flex">
        <div
          className="relative flex w-[5.25rem] shrink-0 flex-col items-center justify-center border-e-[1.5px] border-dashed py-3"
          style={{ borderColor: color, color }}
        >
          <span className="text-2xl font-bold leading-8">{toPersianDigits(coupon.discountPercentage)}٪</span>
          <span className="text-[11px] font-bold">تخفیف</span>
          <Notch edge="top" color={color} />
          <Notch edge="bottom" color={color} />
        </div>

        <div className="min-w-0 flex-1 space-y-2 py-3 pe-3 ps-4">
          <div className="flex items-center justify-between gap-2 text-xs font-bold">
            <span style={{ color }}>{coupon.isPrivate ? "مخصوص شما" : "تخفیف عمومی"}</span>
            {usable ? (
              coupon.expiresAt && (
                <span className="text-[11px] font-medium text-[var(--sf-ink)]/60">
                  {formatRemainingTime(Date.parse(coupon.expiresAt) - now)} مانده
                </span>
              )
            ) : (
              <span className="text-[11px] text-[var(--sf-ink)]/60">{STATE_LABELS[coupon.state]}</span>
            )}
          </div>

          {coupon.termsUnknown ? (
            <p className="text-[11px] text-[var(--sf-ink)]/60">این کد دیگر در فروشگاه وجود ندارد.</p>
          ) : (
            <ul className="space-y-0.5 text-[11px] leading-5 text-[var(--sf-ink)]/70">
              <li>
                {coupon.minOrderAmount > 0
                  ? `خرید از ${formatTomanGlyph(coupon.minOrderAmount)}`
                  : "بدون حداقل خرید"}
                {"، "}
                {coupon.maxDiscountAmount === null
                  ? "بدون سقف تخفیف"
                  : `تا ${formatTomanGlyph(coupon.maxDiscountAmount)} تخفیف`}
              </li>
              <li>
                {usageText(coupon)}
                {coupon.expiresAt && `، اعتبار تا ${formatJalali(coupon.expiresAt)}`}
              </li>
            </ul>
          )}

          {usable ? (
            <CouponCodeChip code={coupon.code} color={color} />
          ) : (
            <p dir="ltr" className="break-all text-right text-sm font-bold tracking-wider text-[var(--sf-ink)]/50">
              {coupon.code}
            </p>
          )}
        </div>
      </div>

      {coupon.orders.length > 0 && (
        <ul className="border-t border-gray-100 px-3">
          {coupon.orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/orders/${order.id}`}
                className="flex min-h-9 items-center justify-between gap-2 text-[11px] text-[var(--sf-ink)]/70"
              >
                <span>
                  {formatTomanGlyph(order.discountAmount)} تخفیف در سفارش {toPersianDigits(order.orderNumber)}
                </span>
                <ChevronLeft className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

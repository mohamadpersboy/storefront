import { computeLivePrice } from "@/lib/cart/live-offers";
import type { IAmazingOffer } from "@/models/AmazingOffer";
import type { IPricePoint } from "@/models/PriceHistory";

type VariantPrice = Parameters<typeof computeLivePrice>[0];
export type OfferWindow = Pick<
  IAmazingOffer,
  "discountType" | "discountValue" | "startAt" | "endAt" | "isActive"
>;

/** سقف نقطه‌های هر اندازه؛ قدیمی‌ترها حذف می‌شوند تا سند بی‌نهایت بزرگ نشود. */
export const MAX_POINTS = 1000;

/** همان قانون سبد (`getLiveOffersByVariant`): شروع و پایان هر دو جزو بازه‌اند. */
function priceAt(variant: VariantPrice, offers: OfferWindow[], time: number): number {
  const live = offers
    .filter((o) => o.isActive && o.startAt.getTime() <= time && o.endAt.getTime() >= time)
    .at(-1);
  return computeLivePrice(variant, live);
}

/**
 * نقطه‌های `from` تا `to` را با فرض ثابت بودن قیمت پایه و شگفت‌انگیزها اضافه
 * می‌کند. قیمت در این بازه فقط با شروع یا پایان یک شگفت‌انگیز عوض می‌شود.
 */
export function extendPoints(
  points: IPricePoint[],
  variant: VariantPrice,
  offers: OfferWindow[],
  from: Date,
  to: Date,
): IPricePoint[] {
  const start = from.getTime();
  const end = to.getTime();
  const boundaries = offers
    .flatMap((o) => [o.startAt.getTime(), o.endAt.getTime() + 1])
    .filter((time) => time > start && time <= end)
    .sort((a, b) => a - b);

  const result = [...points];
  for (const time of [start, ...boundaries]) {
    // دو تغییر در یک لحظه: فقط آخری دیده شده است.
    if (result.at(-1)?.at.getTime() === time) result.pop();
    const price = priceAt(variant, offers, time);
    if (result.at(-1)?.price !== price) result.push({ at: new Date(time), price });
  }
  return result.slice(-MAX_POINTS);
}

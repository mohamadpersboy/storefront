import type { Types } from "mongoose";
import { AmazingOffer } from "@/models/AmazingOffer";
import type { CartAmazingOfferSnapshot } from "@/lib/cart/recompute-cart-item";
import { computeAmazingOfferPrice } from "@/lib/utils/amazing-offer";
import { computeFinalPrice } from "@/lib/utils/pricing";

export function liveOfferKey(
  productId: Types.ObjectId | string,
  variantId: Types.ObjectId | string,
): string {
  return `${String(productId)}:${String(variantId)}`;
}

/**
 * شگفت‌انگیزهای زنده (فعال و داخل بازه زمانی) این محصولات، با یک Query.
 * سبد، ثبت سفارش و فرم سفارش پنل همه از همین تابع می‌خوانند تا قیمتی که
 * دیده می‌شود همان قیمت سفارش باشد.
 */
export async function getLiveOffersByVariant(
  productIds: string[],
): Promise<Map<string, CartAmazingOfferSnapshot>> {
  const now = new Date();
  const offers = await AmazingOffer.find({
    productId: { $in: productIds },
    isActive: true,
    startAt: { $lte: now },
    endAt: { $gte: now },
  })
    .select("productId variantId discountType discountValue")
    .lean();
  return new Map(
    offers.map((o) => [
      liveOfferKey(o.productId, o.variantId),
      { discountType: o.discountType, discountValue: o.discountValue },
    ]),
  );
}

/** قیمت همین لحظه: کمترین قیمت بین تخفیف خود Variant و شگفت‌انگیز زنده. */
export function computeLivePrice(
  variant: { price: number; discountPercent?: number; discountAmount?: number },
  offer?: CartAmazingOfferSnapshot | null,
): number {
  const variantPrice = computeFinalPrice(
    variant.price,
    variant.discountPercent ?? 0,
    variant.discountAmount ?? 0,
  );
  if (!offer) return variantPrice;
  return Math.min(
    variantPrice,
    computeAmazingOfferPrice(variant.price, offer.discountType, offer.discountValue),
  );
}

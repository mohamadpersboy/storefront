import type { Types } from "mongoose";
import { AmazingOffer } from "@/models/AmazingOffer";
import type { CartAmazingOfferSnapshot } from "@/lib/cart/recompute-cart-item";

export function liveOfferKey(
  productId: Types.ObjectId | string,
  variantId: Types.ObjectId | string,
): string {
  return `${String(productId)}:${String(variantId)}`;
}

/**
 * شگفت‌انگیزهای زنده (فعال و داخل بازه زمانی) این محصولات، با یک Query.
 * سبد و ثبت سفارش مشتری هر دو از همین تابع می‌خوانند تا قیمتی که
 * مشتری در سبد می‌بیند همان قیمت سفارش باشد.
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

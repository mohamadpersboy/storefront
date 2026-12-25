import { z } from "zod";
import { MAX_GUEST_FAVORITES } from "@/lib/storefront/guest-favorites";

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const productIdSchema = z.string().regex(objectIdRegex, "محصول انتخاب‌شده معتبر نیست");

export const toggleFavoriteSchema = z.object({
  productId: productIdSchema,
});

/** فهرست علاقه‌مندی مهمان: هم برای انتقال به حساب، هم برای گرفتن کارت‌ها. */
export const guestFavoritesSchema = z.object({
  productIds: z.array(productIdSchema).min(1).max(MAX_GUEST_FAVORITES),
});

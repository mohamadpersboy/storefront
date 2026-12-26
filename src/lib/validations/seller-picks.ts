import { z } from "zod";

const productIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "محصول انتخاب‌شده معتبر نیست");

export const addSellerPickSchema = z.object({ productId: productIdSchema });

/** ترتیب تازه: شناسه محصول‌ها از اول به آخر. */
export const reorderSellerPicksSchema = z.object({
  productIds: z
    .array(productIdSchema)
    .min(1)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length, "یک محصول دو بار آمده است"),
});

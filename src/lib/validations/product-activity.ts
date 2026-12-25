import { z } from "zod";

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, "شناسه معتبر نیست");

export const PRODUCT_ACTIVITY_EVENTS = ["view", "select", "favorite"] as const;
export type ProductActivityEvent = (typeof PRODUCT_ACTIVITY_EVENTS)[number];

export const productActivitySchema = z
  .object({
    event: z.enum(PRODUCT_ACTIVITY_EVENTS),
    productId: objectId,
    variantId: objectId.nullish(),
  })
  .refine((value) => value.event !== "select" || Boolean(value.variantId), {
    path: ["variantId"],
    message: "اندازه مشخص نیست",
  });

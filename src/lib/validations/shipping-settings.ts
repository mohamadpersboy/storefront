import { z } from "zod";

export const updateShippingSettingsSchema = z.object({
  freeShippingEnabled: z.boolean(),
  freeShippingThreshold: z.number().min(0, "مبلغ نمی‌تواند منفی باشد"),
  /** `null` یعنی مبلغی تعیین نشده است؛ صفر مبلغ معتبر نیست. */
  prepaidShippingCost: z
    .number()
    .int("مبلغ باید عدد صحیح باشد")
    .positive("مبلغ ثابت پیش‌کرایه باید بیشتر از صفر باشد")
    .nullable()
    .optional(),
});

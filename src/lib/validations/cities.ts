import { z } from "zod";
import { normalizeCityName } from "@/lib/locations/city-name";

const cityNameSchema = z
  .string({ error: "نام شهر الزامی است" })
  .transform(normalizeCityName)
  .pipe(
    z
      .string()
      .min(2, "نام شهر باید حداقل ۲ حرف باشد")
      .max(60, "نام شهر حداکثر ۶۰ حرف است"),
  );

export const createCitySchema = z.object({
  provinceId: z.string().regex(/^[a-f\d]{24}$/i, "شناسه استان معتبر نیست"),
  name: cityNameSchema,
});

export const updateCitySchema = z
  .object({ name: cityNameSchema.optional(), isActive: z.boolean().optional() })
  .refine((v) => v.name !== undefined || v.isActive !== undefined, {
    message: "تغییری ارسال نشده است",
  });

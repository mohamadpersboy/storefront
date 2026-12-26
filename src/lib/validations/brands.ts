import { z } from "zod";
import { isMediaAssetForFolder } from "@/lib/media/validation";

const brandFieldsSchema = z.object({
  name: z.string().trim().min(2, "نام برند باید حداقل ۲ حرف باشد"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug فقط می‌تواند شامل حروف انگلیسی، عدد و خط تیره باشد"),
  imageUrl: z.string().trim().url("آدرس تصویر معتبر نیست").nullable().optional(),
  imagePublicId: z.string().trim().nullable().optional(),
  imageBlurDataUrl: z.string().trim().nullable().optional(),
  isActive: z.boolean().optional().default(true),
  showOnHomepage: z.boolean().optional().default(false),
  sortOrder: z.number().int().optional().default(0),
});

function validateBrandImage(
  value: { imageUrl?: string | null; imagePublicId?: string | null },
  ctx: z.RefinementCtx,
) {
  if (value.imageUrl === undefined && value.imagePublicId === undefined) return;
  if (value.imageUrl === null && value.imagePublicId === null) return;
  if (
    typeof value.imageUrl !== "string" ||
    typeof value.imagePublicId !== "string" ||
    !isMediaAssetForFolder(value.imageUrl, value.imagePublicId, "brands")
  ) {
    ctx.addIssue({ code: "custom", path: ["imagePublicId"], message: "تصویر باید از آپلودر برندها باشد" });
  }
}

export const createBrandSchema = brandFieldsSchema.superRefine(validateBrandImage);

/**
 * بدون مقدار پیش‌فرض: وگرنه هر ویرایش جزئی، برند غیرفعال را فعال، ترتیبش را
 * صفر و «نمایش در صفحه اصلی» را خاموش می‌کند (Zod پیش‌فرض را روی فیلد
 * نفرستاده هم اعمال می‌کند).
 */
export const updateBrandSchema = brandFieldsSchema
  .extend({ isActive: z.boolean(), showOnHomepage: z.boolean(), sortOrder: z.number().int() })
  .partial()
  .superRefine(validateBrandImage);

import { z } from "zod";
import { isMediaAssetForFolder } from "@/lib/media/validation";

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const categoryFieldsSchema = z.object({
  name: z.string().trim().min(2, "نام دسته‌بندی باید حداقل ۲ حرف باشد"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug فقط می‌تواند شامل حروف انگلیسی، عدد و خط تیره باشد"),
  parentId: z
    .string()
    .regex(objectIdRegex, "شناسه دسته والد معتبر نیست")
    .nullable()
    .optional(),
  isActive: z.boolean().optional().default(true),
  imageUrl: z.string().trim().url("آدرس تصویر معتبر نیست").nullable().optional(),
  imagePublicId: z.string().trim().nullable().optional(),
  imageBlurDataUrl: z.string().trim().nullable().optional(),
  showOnHomepage: z.boolean().optional(),
});

function validateCategoryImage(
  value: { imageUrl?: string | null; imagePublicId?: string | null },
  ctx: z.RefinementCtx,
) {
  if (value.imageUrl === undefined && value.imagePublicId === undefined) return;
  if (value.imageUrl === null && value.imagePublicId === null) return;
  if (
    typeof value.imageUrl !== "string" ||
    typeof value.imagePublicId !== "string" ||
    !isMediaAssetForFolder(value.imageUrl, value.imagePublicId, "categories")
  ) {
    ctx.addIssue({ code: "custom", path: ["imagePublicId"], message: "تصویر باید از آپلودر دسته‌بندی‌ها باشد" });
  }
}

export const createCategorySchema = categoryFieldsSchema.superRefine(validateCategoryImage);

/**
 * بدون مقدار پیش‌فرض: وگرنه ویرایشی که وضعیت را نمی‌فرستد، دسته غیرفعال را
 * فعال می‌کند (Zod پیش‌فرض را روی فیلد نفرستاده هم اعمال می‌کند). هم‌الگو با
 * `updateBrandSchema`. ترتیب از این مسیر عوض نمی‌شود.
 */
export const updateCategorySchema = categoryFieldsSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .superRefine(validateCategoryImage);

/** ترتیب تازه دسته‌های یک والد، از اول به آخر. `null` یعنی دسته‌های اصلی. */
export const reorderCategoriesSchema = z.object({
  parentId: z.string().regex(objectIdRegex, "شناسه دسته والد معتبر نیست").nullable(),
  categoryIds: z
    .array(z.string().regex(objectIdRegex, "شناسه دسته‌بندی معتبر نیست"))
    .min(1)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length, "یک دسته‌بندی دو بار آمده است"),
});

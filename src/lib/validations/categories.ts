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
  sortOrder: z.number().int().optional().default(0),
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
export const updateCategorySchema = categoryFieldsSchema.partial().superRefine(validateCategoryImage);

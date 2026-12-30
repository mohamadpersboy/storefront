import { z } from "zod";
import { isMediaAssetForFolder } from "@/lib/media/validation";

const bannerFieldsSchema = z.object({
  // خالی یعنی اسلاید بدون عنوان. مقدار پیش‌فرض عمداً نیست تا ویرایش جزئی عنوان را پاک نکند.
  title: z.string().trim().max(80, "عنوان حداکثر ۸۰ حرف").nullable().optional(),
  subtitle: z.string().trim().max(160, "توضیح کوتاه حداکثر ۱۶۰ حرف").nullable().optional(),
  ctaLabel: z.string().trim().max(30, "متن دکمه حداکثر ۳۰ حرف").nullable().optional(),
  href: z
    .string()
    .trim()
    .min(1, "لینک مقصد الزامی است")
    .refine(
      (value) => value.startsWith("/") || /^https?:\/\//.test(value),
      "لینک باید با / یا http شروع شود",
    ),
  imageUrl: z.string().trim().url("آدرس تصویر معتبر نیست"),
  imagePublicId: z.string().trim().min(1, "شناسه تصویر معتبر نیست"),
  imageBlurDataUrl: z.string().trim().nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

function validateBannerImage(
  value: { imageUrl?: string; imagePublicId?: string },
  ctx: z.RefinementCtx,
) {
  if (value.imageUrl === undefined && value.imagePublicId === undefined) return;
  if (
    typeof value.imageUrl !== "string" ||
    typeof value.imagePublicId !== "string" ||
    !isMediaAssetForFolder(value.imageUrl, value.imagePublicId, "banners")
  ) {
    ctx.addIssue({ code: "custom", path: ["imagePublicId"], message: "تصویر باید از آپلودر بنرها باشد" });
  }
}

export const createBannerSchema = bannerFieldsSchema.superRefine(validateBannerImage);
export const updateBannerSchema = bannerFieldsSchema.partial().superRefine(validateBannerImage);

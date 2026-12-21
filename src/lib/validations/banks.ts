import { z } from "zod";
import { isMediaAssetForFolder } from "@/lib/media/validation";

const bankFieldsSchema = z.object({
  name: z.string().trim().min(2, "نام بانک باید حداقل ۲ حرف باشد").max(60),
  logoUrl: z.string().trim().url("آدرس لوگو معتبر نیست").nullable().optional(),
  logoPublicId: z.string().trim().nullable().optional(),
  isActive: z.boolean().optional(),
});

function validateBankLogo(
  value: { logoUrl?: string | null; logoPublicId?: string | null },
  ctx: z.RefinementCtx,
) {
  if (value.logoUrl === undefined && value.logoPublicId === undefined) return;
  if (value.logoUrl === null && value.logoPublicId === null) return;
  if (
    typeof value.logoUrl !== "string" ||
    typeof value.logoPublicId !== "string" ||
    !isMediaAssetForFolder(value.logoUrl, value.logoPublicId, "banks")
  ) {
    ctx.addIssue({ code: "custom", path: ["logoPublicId"], message: "لوگو باید از آپلودر بانک‌ها باشد" });
  }
}

export const createBankSchema = bankFieldsSchema.superRefine(validateBankLogo);
export const updateBankSchema = bankFieldsSchema.partial().superRefine(validateBankLogo);

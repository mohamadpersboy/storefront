import { z } from "zod";

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, "نام باید حداقل ۲ حرف باشد").max(100),
});

/** مرحلهٔ خوش‌آمد بعد از اولین ورود؛ هر دو فیلد اختیاری‌اند. */
export const completeSignupSchema = z.object({
  fullName: updateProfileSchema.shape.fullName.optional(),
  referralCode: z.string().trim().min(1).max(20).optional(),
});

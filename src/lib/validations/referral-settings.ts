import { z } from "zod";

export const updateReferralSettingsSchema = z
  .object({
    enabled: z.boolean(),
    // null = بدون محدودیت — عمداً nullable نه اختیاری با ۰، تا «نامحدود» با «صفر دعوت مجاز» اشتباه نشود.
    maxReferralsPerUser: z.number().int().min(1, "حداقل ۱ دعوت باید مجاز باشد").nullable(),
    rewardPercentage: z
      .number()
      .min(0, "درصد نمی‌تواند منفی باشد")
      .max(100, "درصد نمی‌تواند بیشتر از ۱۰۰ باشد")
      .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-9, "درصد حداکثر دو رقم اعشار دارد"),
    // null = همیشه
    rewardMonths: z
      .number()
      .int("تعداد ماه باید عدد کامل باشد")
      .min(1, "مدت باید حداقل ۱ ماه باشد")
      .max(1200, "مدت بیش از حد بزرگ است")
      .nullable(),
  })
  .refine((data) => !data.enabled || data.rewardPercentage > 0, {
    path: ["rewardPercentage"],
    message: "برای فعال کردن، درصد پاداش را بیشتر از صفر وارد کنید",
  });

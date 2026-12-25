import { z } from "zod";

export const payReferralRewardsSchema = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/, "دوره نامعتبر است"),
  /** جمعی که مالک روی صفحه دیده و تأیید کرده است؛ با محاسبه سرور مقایسه می‌شود. */
  expectedTotal: z.number().int().positive("مبلغ نامعتبر است"),
});

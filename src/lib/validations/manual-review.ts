import { z } from "zod";
import {
  MANUAL_REVIEW_FILTER_REASONS,
  MANUAL_REVIEW_KINDS,
  MAX_WINDOW,
} from "@/lib/reconciliation/manual-review";

/** پارامترهای Query نمای فقط‌خواندنی «نیازمند بررسی دستی». */
export const manualReviewQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    kind: z.enum(MANUAL_REVIEW_KINDS).optional(),
    reason: z.enum(MANUAL_REVIEW_FILTER_REASONS as [string, ...string[]]).optional(),
  })
  .refine((q) => q.page * q.pageSize <= MAX_WINDOW, {
    message: "صفحه بیش از حد عمیق است؛ فیلتر را محدودتر کنید",
    path: ["page"],
  });

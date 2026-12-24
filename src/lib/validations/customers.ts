import { z } from "zod";
import { toEnglishDigits } from "@/lib/utils/format";

export const customersListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(100).transform(toEnglishDigits).optional(),
});

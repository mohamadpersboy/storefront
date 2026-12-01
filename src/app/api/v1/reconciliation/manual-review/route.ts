import type { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/connect";
import { requireApiUser } from "@/lib/auth/api-guard";
import { PERMISSIONS, roleHasPermission } from "@/lib/constants/rbac";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { manualReviewQuerySchema } from "@/lib/validations/manual-review";
import { listManualReviews, type ManualReviewReason } from "@/lib/reconciliation/manual-review";

/**
 * نمای **فقط‌خواندنی** رکوردهای `needsManualReview` (پرداخت سفارش و شارژ کیف پول).
 * فقط `GET` وجود دارد؛ هیچ متد نوشتن، تأیید، استرداد یا تغییر وضعیتی تعریف نشده.
 * دسترسی: `payments.read` و `wallet.manage` (ادمین/سوپرادمین؛ کارمند عادی ندارد).
 */
export async function GET(request: NextRequest) {
  const guard = await requireApiUser(PERMISSIONS.PAYMENTS_READ);
  if (guard.response) return guard.response;
  if (!roleHasPermission(guard.user.role, PERMISSIONS.WALLET_MANAGE)) {
    return apiError("شما به این بخش دسترسی ندارید", { status: 403 });
  }

  const parsed = manualReviewQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) {
    return apiError("پارامترهای درخواست معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }
  const { page, pageSize, kind } = parsed.data;
  const reason = parsed.data.reason as ManualReviewReason | undefined;

  await connectToDatabase();
  const result = await listManualReviews({ page, pageSize, kind, reason });
  const totalPages = Math.max(1, Math.ceil(result.total / pageSize));

  return apiSuccess(
    { items: result.items, summary: result.summary },
    {
      pagination: {
        totalDocs: result.total,
        totalPages,
        page,
        limit: pageSize,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    },
  );
}

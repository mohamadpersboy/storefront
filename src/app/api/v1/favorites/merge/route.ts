import { connectToDatabase } from "@/lib/db/connect";
import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { mergeFavorites } from "@/lib/storefront/merge-favorites";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { guestFavoritesSchema } from "@/lib/validations/favorites";

/** انتقال علاقه‌مندی‌های قبل از ورود به حساب کاربر واردشده. */
export async function POST(request: Request) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  const parsed = guestFavoritesSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  return apiSuccess(await mergeFavorites(guard.user.id, parsed.data.productIds));
}

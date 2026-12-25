import { connectToDatabase } from "@/lib/db/connect";
import { getProductCardsByIds } from "@/lib/storefront/get-favorite-products";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { guestFavoritesSchema } from "@/lib/validations/favorites";

/**
 * کارت محصول‌های فهرست مهمان. عمومی است: فقط اطلاعات محصول‌های منتشرشده را
 * می‌دهد، همان که در صفحه‌های فروشگاه دیده می‌شود. ترتیب ورودی حفظ می‌شود.
 */
export async function GET(request: Request) {
  const ids = new URL(request.url).searchParams.get("ids") ?? "";
  const parsed = guestFavoritesSchema.safeParse({ productIds: ids.split(",") });
  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  return apiSuccess({ items: await getProductCardsByIds(parsed.data.productIds) });
}

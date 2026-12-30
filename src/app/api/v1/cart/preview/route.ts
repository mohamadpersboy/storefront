import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { getCartPreview } from "@/lib/cart/cart-preview";
import { connectToDatabase } from "@/lib/db/connect";
import { apiSuccess } from "@/lib/utils/api-response";

/** سبد خود کاربر برای پاپ‌آپ هدر؛ فقط خواندنی (نگاه کنید `getCartPreview`). */
export async function GET() {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  await connectToDatabase();
  return apiSuccess(await getCartPreview(guard.user.id));
}

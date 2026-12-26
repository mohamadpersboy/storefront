import { isValidObjectId } from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { logActivity } from "@/lib/audit/log-activity";
import { listSellerPicks, removeSellerPick } from "@/lib/seller-picks/store";

/** فقط از فهرست پیشنهاد حذف می‌شود؛ خود محصول دست نمی‌خورد. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ productId: string }> },
) {
  const guard = await requireApiUser(PERMISSIONS.PRODUCTS_UPDATE);
  if (guard.response) return guard.response;

  const { productId } = await params;
  if (!isValidObjectId(productId)) return apiError("محصول یافت نشد", { status: 404 });

  await connectToDatabase();
  if (await removeSellerPick(productId)) {
    await logActivity({
      actor: guard.user,
      action: "seller_pick.removed",
      targetType: "Product",
      targetId: productId,
      description: "یک محصول از پیشنهاد فروشنده حذف شد",
    });
  }
  return apiSuccess(await listSellerPicks(), { message: "محصول از فهرست حذف شد" });
}

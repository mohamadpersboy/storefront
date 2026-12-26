import { connectToDatabase } from "@/lib/db/connect";
import { Product } from "@/models/Product";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { logActivity } from "@/lib/audit/log-activity";
import { addSellerPick, listSellerPicks, reorderSellerPicks } from "@/lib/seller-picks/store";
import { addSellerPickSchema, reorderSellerPicksSchema } from "@/lib/validations/seller-picks";

export async function GET() {
  const guard = await requireApiUser(PERMISSIONS.PRODUCTS_READ);
  if (guard.response) return guard.response;

  await connectToDatabase();
  return apiSuccess(await listSellerPicks());
}

export async function POST(request: Request) {
  const guard = await requireApiUser(PERMISSIONS.PRODUCTS_UPDATE);
  if (guard.response) return guard.response;

  const parsed = addSellerPickSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("محصول انتخاب‌شده معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  const product = await Product.findById(parsed.data.productId).select("title").lean();
  if (!product) return apiError("محصول یافت نشد", { status: 404 });

  if ((await addSellerPick(product._id)) === "exists") {
    return apiError("این محصول از قبل در پیشنهاد فروشنده است", { status: 409 });
  }

  await logActivity({
    actor: guard.user,
    action: "seller_pick.added",
    targetType: "Product",
    targetId: String(product._id),
    description: `«${product.title}» به پیشنهاد فروشنده اضافه شد`,
  });
  return apiSuccess(await listSellerPicks(), { message: "محصول اضافه شد", status: 201 });
}

/** ترتیب تازه فهرست. */
export async function PATCH(request: Request) {
  const guard = await requireApiUser(PERMISSIONS.PRODUCTS_UPDATE);
  if (guard.response) return guard.response;

  const parsed = reorderSellerPicksSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("ترتیب ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  await reorderSellerPicks(parsed.data.productIds);
  return apiSuccess(await listSellerPicks(), { message: "ترتیب ذخیره شد" });
}

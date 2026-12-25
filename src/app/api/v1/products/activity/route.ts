import { getCurrentUser } from "@/lib/auth/current-user";
import { ROLES } from "@/lib/constants/rbac";
import { connectToDatabase } from "@/lib/db/connect";
import { isBotUserAgent } from "@/lib/product-stats/bots";
import { recordProductStat } from "@/lib/product-stats/record";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { productActivitySchema } from "@/lib/validations/product-activity";
import { Product } from "@/models/Product";

/**
 * شمارش بازدید، انتخاب اندازه و علاقه‌مندی (FIX-024). عمومی است، چون بیشتر
 * بازدیدکننده‌ها وارد نشده‌اند. تکراری نبودن را مرورگر بررسی می‌کند
 * (`product-activity.ts`) تا نشانی یا شناسه کسی ذخیره نشود.
 */
export async function POST(request: Request) {
  const parsed = productActivitySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const ignored = apiSuccess({ recorded: false });
  if (isBotUserAgent(request.headers.get("user-agent"))) return ignored;

  const { event, productId, variantId } = parsed.data;
  try {
    const user = await getCurrentUser();
    if (user && user.role !== ROLES.CUSTOMER) return ignored;

    await connectToDatabase();
    const product = await Product.findOne({ _id: productId, status: "published" })
      .select("variants._id")
      .lean();
    if (!product) return apiError("این محصول در دسترس نیست", { status: 404 });
    if (variantId && !product.variants.some((v) => String(v._id) === variantId)) {
      return apiError("این اندازه در دسترس نیست", { status: 404 });
    }

    await recordProductStat({
      productId,
      variantId: event === "view" ? null : (variantId ?? null),
      field: event === "favorite" ? "favorites" : "views",
    });
    return apiSuccess({ recorded: true });
  } catch (error) {
    console.error("[product-stats] activity failed:", error);
    return apiError("ثبت نشد", { status: 503 });
  }
}

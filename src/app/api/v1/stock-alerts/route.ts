import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { connectToDatabase } from "@/lib/db/connect";
import { variantAvailability } from "@/lib/notifications/back-in-stock";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { stockAlertSchema } from "@/lib/validations/stock-alerts";
import { Product } from "@/models/Product";
import { StockAlert } from "@/models/StockAlert";

async function readRequest(request: Request) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return { response: guard.response };

  const parsed = stockAlertSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return {
      response: apiError("اطلاعات ارسالی معتبر نیست", {
        status: 422,
        errors: parsed.error.flatten().fieldErrors,
      }),
    };
  }
  await connectToDatabase();
  const { productId, variantId } = parsed.data;
  return { alert: { user: guard.user.id, product: productId, variantId } };
}

/** «موجود شد خبرم کن»: ثبت برای یک اندازهٔ ناموجود؛ تکرارش بی‌اثر است. */
export async function POST(request: Request) {
  const { alert, response } = await readRequest(request);
  if (!alert) return response;

  const product = await Product.findOne({
    _id: alert.product,
    status: "published",
    deletedAt: null,
  })
    .select("status deletedAt variants")
    .lean();
  const available = product && variantAvailability(product).get(alert.variantId);
  if (available === null || available === undefined) {
    return apiError("این محصول در دسترس نیست", { status: 404 });
  }
  if (available) {
    return apiError("این اندازه همین حالا موجود است. صفحه را تازه کنید.", { status: 409 });
  }

  await StockAlert.updateOne(alert, { $setOnInsert: alert }, { upsert: true });
  return apiSuccess({ subscribed: true }, { message: "وقتی موجود شد خبرتان می‌کنیم" });
}

/** انصراف از خبر. */
export async function DELETE(request: Request) {
  const { alert, response } = await readRequest(request);
  if (!alert) return response;

  await StockAlert.deleteOne(alert);
  return apiSuccess({ subscribed: false }, { message: "درخواست خبر لغو شد" });
}

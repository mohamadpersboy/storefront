import { connectToDatabase } from "@/lib/db/connect";
import { Product } from "@/models/Product";
import { getShippingSettings } from "@/models/ShippingSettings";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { updateShippingSettingsSchema } from "@/lib/validations/shipping-settings";
import { logActivity } from "@/lib/audit/log-activity";

export async function GET() {
  const guard = await requireApiUser(PERMISSIONS.SETTINGS_MANAGE);
  if (guard.response) return guard.response;

  await connectToDatabase();
  const settings = await getShippingSettings();

  return apiSuccess({
    freeShippingEnabled: settings.freeShippingEnabled,
    freeShippingThreshold: settings.freeShippingThreshold,
    prepaidShippingCost: settings.prepaidShippingCost ?? null,
  });
}

export async function PATCH(request: Request) {
  const guard = await requireApiUser(PERMISSIONS.SETTINGS_MANAGE);
  if (guard.response) return guard.response;
  const { user: actor } = guard;

  const json = await request.json().catch(() => null);
  const parsed = updateShippingSettingsSchema.safeParse(json);
  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  if (
    parsed.data.prepaidShippingCost === null &&
    (await Product.exists({ shippingMethod: "prepaid" }))
  ) {
    const message =
      "تا وقتی محصول پیش‌کرایه دارید، مبلغ ثابت پیش‌کرایه نمی‌تواند خالی باشد. اول روش ارسال آن محصول‌ها را پس‌کرایه کنید.";
    return apiError(message, { status: 422, errors: { prepaidShippingCost: [message] } });
  }
  const settings = await getShippingSettings();
  Object.assign(settings, parsed.data);
  await settings.save();

  await logActivity({
    actor,
    action: "shipping_settings.updated",
    targetType: "ShippingSettings",
    description: `تنظیمات ارسال ویرایش شد (ارسال رایگان: ${
      settings.freeShippingEnabled
        ? `فعال از ${settings.freeShippingThreshold.toLocaleString("fa-IR")} تومان`
        : "غیرفعال"
    }، مبلغ ثابت پیش‌کرایه: ${
      settings.prepaidShippingCost
        ? `${settings.prepaidShippingCost.toLocaleString("fa-IR")} تومان`
        : "تعیین نشده"
    })`,
  });

  return apiSuccess(null, { message: "تنظیمات ارسال ذخیره شد" });
}

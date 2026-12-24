import { getShippingRules } from "@/models/ShippingSettings";
import { isValidPrepaidCost } from "@/lib/shipping/quote";

/** پیام خطا اگر محصول پیش‌کرایه بدون «مبلغ ثابت پیش‌کرایه» ذخیره شود. */
export async function getPrepaidShippingError(): Promise<string | null> {
  const { prepaidShippingCost } = await getShippingRules();
  if (isValidPrepaidCost(prepaidShippingCost)) return null;
  return "برای محصول پیش‌کرایه، اول «مبلغ ثابت پیش‌کرایه» را در تنظیمات، بخش ارسال وارد کنید.";
}

import { env } from "@/config/env";
import type { GatewayCallbackResult } from "@/lib/payment/process-gateway-callback";

/**
 * مقصد مرورگر مشتری بعد از برگشت از درگاه: صفحه لینک پرداخت اگر پرداخت از آن
 * شروع شده، سبد خرید اگر سفارشی ثبت نشده، وگرنه صفحه نتیجه.
 */
export function callbackRedirectUrl(result: GatewayCallbackResult, linkPath: string | null): URL {
  if (result.cartNotice) {
    const url = new URL("/cart", env.NEXT_PUBLIC_APP_URL);
    url.searchParams.set("payment", result.cartNotice);
    return url;
  }
  const url = new URL(linkPath ?? "/payment/result", env.NEXT_PUBLIC_APP_URL);
  url.searchParams.set("status", result.outcome);
  if (result.orderNumber !== undefined) url.searchParams.set("orderNumber", String(result.orderNumber));
  if (result.amount !== undefined) url.searchParams.set("amount", String(result.amount));
  return url;
}

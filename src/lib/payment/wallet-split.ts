/**
 * حداقل مبلغ یک پرداخت درگاه (تومان). زرین‌پال کمتر از این را با کد `-9` رد
 * می‌کند («The amount must be at least 1500»، مشاهده‌شده روی درگاه واقعی، دسامبر ۲۰۲۶).
 */
export const MIN_GATEWAY_AMOUNT = 1500;

/**
 * سهم کیف پول در پرداخت ترکیبی. اگر باقی‌مانده کمتر از حداقل درگاه شود، سهم
 * کیف پول کم می‌شود تا درگاه پرداخت را رد نکند (۸۰۰ تومان باقی‌مانده ← ۱٬۵۰۰).
 * وقتی کل مبلغ خودش کمتر از حداقل باشد، چیزی برای جابه‌جایی نیست.
 */
export function computeWalletPortion(walletBalance: number, total: number): number {
  const portion = Math.min(Math.max(0, walletBalance), Math.max(0, total));
  const rest = total - portion;
  if (rest > 0 && rest < MIN_GATEWAY_AMOUNT && total >= MIN_GATEWAY_AMOUNT) {
    return total - MIN_GATEWAY_AMOUNT;
  }
  return portion;
}

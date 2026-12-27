/**
 * تغییرهایی که از آخرین باری که مشتری سبدش را دید رخ داده است (FIX-044). مبنا همان
 * قیمت و تعداد ذخیره‌شده در سبد است؛ این فایل در مرورگر هم استفاده می‌شود.
 */

export const CART_CHANGED_MESSAGE =
  "تعداد محصولات یا قیمتشان تغییر کرده است. لطفاً بعد از بررسی مجدد، برای پرداخت اقدام نمایید.";

export interface CartItemChange {
  itemId: string;
  /** قیمت واحدی که مشتری قبلاً دیده بود. */
  previousPrice?: number;
  /** تعداد قبلی، وقتی به اندازه موجودی انبار کم شده است. */
  previousQuantity?: number;
  /** قبلاً قابل خرید بود و حالا نیست. */
  becameUnavailable?: true;
}

interface CartLine {
  quantity: number;
  finalUnitPrice: number;
  isAvailable: boolean;
}

/** `null` یعنی چیزی عوض نشده است. قیمت صفر یعنی «نامشخص» و مقایسه نمی‌شود. */
export function diffCartLine(itemId: string, before: CartLine, after: CartLine): CartItemChange | null {
  const change: CartItemChange = { itemId };
  if (
    before.finalUnitPrice > 0 &&
    after.finalUnitPrice > 0 &&
    before.finalUnitPrice !== after.finalUnitPrice
  ) {
    change.previousPrice = before.finalUnitPrice;
  }
  if (after.quantity < before.quantity) change.previousQuantity = before.quantity;
  if (before.isAvailable && !after.isAvailable) change.becameUnavailable = true;
  return Object.keys(change).length > 1 ? change : null;
}

/**
 * تنها جای محاسبه روش و هزینه ارسال. سبد، ثبت سفارش مشتری و سفارش دستی
 * پنل همه از همین تابع خالص استفاده می‌کنند.
 */
export const ITEM_SHIPPING_METHODS = ["prepaid", "postpaid"] as const;
export type ItemShippingMethod = (typeof ITEM_SHIPPING_METHODS)[number];

export const ORDER_SHIPPING_METHODS = ["free", "prepaid", "postpaid"] as const;
export type OrderShippingMethod = (typeof ORDER_SHIPPING_METHODS)[number];

export const POSTPAID_SHIPPING_TEXT = "پس‌کرایه، پرداخت هنگام تحویل";
export const MIXED_SHIPPING_NOTICE =
  "چون بخشی از سبد شما پس‌کرایه است، کل سفارش پس‌کرایه ارسال می‌شود.";

export interface ShippingRules {
  freeShippingEnabled: boolean;
  freeShippingThreshold: number;
  /** مبلغ ثابت پیش‌کرایه برای کل سفارش؛ `null` یعنی هنوز تعیین نشده. */
  prepaidShippingCost: number | null;
}

export interface ShippingQuote {
  method: OrderShippingMethod;
  cost: number;
  /** سبد هم کالای پیش‌کرایه دارد هم پس‌کرایه، و کل سفارش پس‌کرایه شده است. */
  isMixed: boolean;
  /** مبلغی که تا ارسال رایگان مانده؛ `null` یعنی خاموش است یا رسیده. */
  remainingToFree: number | null;
}

/** محصولات قدیمی این فیلد را ندارند؛ آن‌ها پس‌کرایه‌اند. */
export function toItemShippingMethod(value: string | null | undefined): ItemShippingMethod {
  return value === "prepaid" ? "prepaid" : "postpaid";
}

export function isValidPrepaidCost(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * @param goodsAmount جمع قیمت کالاها بعد از همه تخفیف‌ها، بدون هزینه ارسال
 */
export function quoteShipping(params: {
  itemMethods: ItemShippingMethod[];
  goodsAmount: number;
  rules: ShippingRules;
}): ShippingQuote {
  const { itemMethods, goodsAmount, rules } = params;

  if (rules.freeShippingEnabled && goodsAmount >= rules.freeShippingThreshold) {
    return { method: "free", cost: 0, isMixed: false, remainingToFree: null };
  }
  const remainingToFree = rules.freeShippingEnabled
    ? rules.freeShippingThreshold - goodsAmount
    : null;

  const hasPostpaid = itemMethods.includes("postpaid");
  // بدون مبلغ معتبر هرگز «پیش‌کرایه با هزینه صفر» ساخته نمی‌شود.
  if (hasPostpaid || !isValidPrepaidCost(rules.prepaidShippingCost)) {
    return {
      method: "postpaid",
      cost: 0,
      isMixed: hasPostpaid && itemMethods.includes("prepaid"),
      remainingToFree,
    };
  }
  return {
    method: "prepaid",
    cost: rules.prepaidShippingCost,
    isMixed: false,
    remainingToFree,
  };
}

/** هزینه‌ای که مدیر در سفارش دستی وارد کرده، به‌جای قانون می‌نشیند. */
export function applyManualShippingCost(
  quote: ShippingQuote,
  manualCost: number | null | undefined,
): ShippingQuote {
  if (manualCost === null || manualCost === undefined) return quote;
  return {
    method: manualCost > 0 ? "prepaid" : "free",
    cost: manualCost,
    isMixed: false,
    remainingToFree: null,
  };
}

/**
 * متن روش ارسال برای نمایش. برای پس‌کرایه هرگز عدد یا «رایگان» برنمی‌گردد.
 * سفارش‌های قدیمی روش ندارند (`null`)؛ فقط همان هزینه ثبت‌شده دیده می‌شود.
 */
export function formatShipping(
  method: OrderShippingMethod | null | undefined,
  cost: number,
  formatMoney: (amount: number) => string,
): string {
  if (method === "postpaid") return POSTPAID_SHIPPING_TEXT;
  if (method === "free") return "رایگان";
  if (method === "prepaid") return `پیش‌کرایه، ${formatMoney(cost)}`;
  return formatMoney(cost);
}

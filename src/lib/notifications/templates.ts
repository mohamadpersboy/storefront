import type { OrderStatus } from "@/lib/constants/order-status";
import { formatJalali } from "@/lib/utils/jalali";
import { formatToman, maskPhoneNumber, toPersianDigits } from "@/lib/utils/format";
import { formatRemainingTime } from "./remaining-time";
import type { NotificationMeta } from "./constants";

/**
 * تمام متن‌های اعلان یک‌جا (هم‌الگو با قالب‌های پیامک) تا تغییر متن
 * فقط یک فایل را عوض کند. خروجی: `{ title, content }` متن ساده.
 */
export interface NotificationText {
  title: string;
  content: string;
}

export interface CouponSnapshot {
  code: string;
  discountPercentage: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  expiresAt: Date;
}

/** Snapshot ساخت‌یافتهٔ کد تخفیف برای کارت چت اعلان‌ها. */
export function couponMeta(c: CouponSnapshot): NotificationMeta {
  return {
    kind: "coupon",
    code: c.code,
    discountPercentage: c.discountPercentage,
    maxDiscountAmount: c.maxDiscountAmount,
    minOrderAmount: c.minOrderAmount,
    expiresAt: c.expiresAt.toISOString(),
  };
}

const COUPON_LINE_PREFIXES = ["کد تخفیف:", "میزان تخفیف:", "حداقل مبلغ سفارش:", "اعتبار تا:"];

/**
 * وقتی کارت کد تخفیف نمایش داده می‌شود، خطوط تکراری `couponLines` از
 * متن حذف می‌شوند تا همان اطلاعات دو بار دیده نشود. هر خط دیگری
 * (مثل جملهٔ پاداش دعوت دوستان) می‌ماند.
 */
export function stripCouponLines(content: string): string {
  return content
    .split("\n")
    .filter((line) => !COUPON_LINE_PREFIXES.some((p) => line.startsWith(p)))
    .join("\n")
    .trim();
}

function num(value: number): string {
  return toPersianDigits(value);
}

function couponLines(c: CouponSnapshot): string[] {
  const lines = [
    `کد تخفیف: ${c.code}`,
    `میزان تخفیف: ${num(c.discountPercentage)}٪${
      c.maxDiscountAmount ? ` (حداکثر ${formatToman(c.maxDiscountAmount)})` : ""
    }`,
  ];
  if (c.minOrderAmount > 0) lines.push(`حداقل مبلغ سفارش: ${formatToman(c.minOrderAmount)}`);
  lines.push(`اعتبار تا: ${formatJalali(c.expiresAt.toISOString())}`);
  return lines;
}

export function orderCreatedText(orderNumber: number): NotificationText {
  return {
    title: "سفارش شما ثبت شد",
    content: `سفارش شماره ${num(orderNumber)} با موفقیت ثبت شد.`,
  };
}

const ORDER_STATUS_TITLES: Partial<Record<OrderStatus, string>> = {
  confirmed: "سفارش شما تأیید شد",
  processing: "سفارش شما در حال آماده‌سازی است",
  ready_to_ship: "سفارش شما آماده ارسال است",
  shipped: "سفارش شما ارسال شد",
  delivered: "سفارش شما تحویل داده شد",
  cancelled: "سفارش شما لغو شد",
  returned: "سفارش شما مرجوع شد",
};

/** برای وضعیتی که پیام ندارد (`pending`) `null` برمی‌گرداند. */
export function orderStatusText(
  status: OrderStatus,
  orderNumber: number,
  refundedAmount = 0,
): NotificationText | null {
  const title = ORDER_STATUS_TITLES[status];
  if (!title) return null;
  const refund = refundedAmount > 0 ? ` ${formatToman(refundedAmount)} به کیف پول شما برگشت.` : "";
  return { title, content: `وضعیت سفارش شماره ${num(orderNumber)} تغییر کرد.${refund}` };
}

export function paymentSuccessText(orderNumber: number): NotificationText {
  return {
    title: "پرداخت شما با موفقیت انجام شد",
    content: `پرداخت سفارش شماره ${num(orderNumber)} تأیید شد.`,
  };
}

export function paymentFailedText(orderNumber: number): NotificationText {
  return {
    title: "پرداخت ناموفق بود",
    content: `پرداخت سفارش شماره ${num(orderNumber)} انجام نشد. در صورت کسر مبلغ، مبلغ به کیف پول یا حساب شما برمی‌گردد.`,
  };
}

export function publicCouponText(c: CouponSnapshot): NotificationText {
  return {
    title: `🎁 کد تخفیف ${num(c.discountPercentage)}٪ فعال شد`,
    content: couponLines(c).join("\n"),
  };
}

export function personalCouponText(c: CouponSnapshot): NotificationText {
  return {
    title: "🎁 یک کد تخفیف اختصاصی برای شما فعال شد",
    content: couponLines(c).join("\n"),
  };
}

export function couponExtendedText(c: CouponSnapshot): NotificationText {
  return {
    title: `🎟️ مهلت کد تخفیف ${num(c.discountPercentage)}٪ تمدید شد`,
    content: [`تا ${formatJalali(c.expiresAt.toISOString())} فرصت استفاده دارید.`, ...couponLines(c)].join("\n"),
  };
}

/** زمان باقی‌مانده واقعی (از `now` تا انقضا)، نه مقدار config. */
export function couponExpiryReminderText(c: CouponSnapshot, now: Date): NotificationText {
  const remaining = formatRemainingTime(c.expiresAt.getTime() - now.getTime());
  const phrase = remaining === "کمتر از یک ساعت" ? remaining : `فقط ${remaining}`;
  return {
    title: `⏰ کد تخفیف شما ${phrase} دیگر اعتبار دارد`,
    content: couponLines(c).join("\n"),
  };
}

/** شمارهٔ دوست پوشیده است (تصمیم مالک). نام ممکن است هنوز وارد نشده باشد. */
export function referralSignupText(invitee: { fullName?: string; phoneNumber: string }): NotificationText {
  const phone = toPersianDigits(maskPhoneNumber(invitee.phoneNumber));
  const name = invitee.fullName?.trim();
  return {
    title: "🎉 یک نفر با کد دعوت شما ثبت‌نام کرد",
    content: [
      `${name ? `${name} با شماره` : "کاربری با شماره"} ${phone} با کد شما در سایت ثبت‌نام کرد.`,
      "از خریدهای تحویل‌شده او پاداش می‌گیرید.",
    ].join("\n"),
  };
}

export function referralFirstPurchaseText(): NotificationText {
  return {
    title: "🎉 یکی از زیرمجموعه‌های شما اولین خرید خود را انجام داد",
    content: "وضعیت زیرمجموعه‌ها را در صفحه دعوت دوستان ببینید.",
  };
}

export function referralRewardText(amount: number, periodLabel: string): NotificationText {
  return {
    title: "💰 پاداش دعوت دوستان به کیف پول شما واریز شد",
    content: `${formatToman(amount)} بابت خرید دوستان شما از ${periodLabel}.`,
  };
}

export function backInStockText(productTitle: string, sizes: string[]): NotificationText {
  return {
    title: "محصول مورد علاقه شما دوباره موجود شد",
    content: `${productTitle}\n${sizes.length > 1 ? "اندازه‌های موجود شده" : "اندازه موجود شده"}: ${sizes.join("، ")}`,
  };
}

export function dailySpecialOfferText(productCount: number): NotificationText {
  return {
    title: `🔥 ${num(productCount)} محصول جدید به پیشنهاد شگفت‌انگیز اضافه شده است`,
    content: "فرصت را از دست ندهید!",
  };
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function parseOrderNumber(content: string): number | null {
  const match = content.match(/شماره\s+([۰-۹0-9]+)/);
  if (!match) return null;
  const ascii = match[1].replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
  const value = Number(ascii);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * اعلان‌های سفارش قدیمی (قبل از فیلد `meta`) داده ساخت‌یافته ندارند.
 * شماره و وضعیت از همان متن‌های Snapshot (قالب‌های بالا) بازسازی می‌شود
 * تا کارت وضعیت سفارش برای آن‌ها هم نمایش داده شود؛ اگر عنوان با هیچ
 * قالبی نخواند `null` برمی‌گردد (بدون حدس). فقط هنگام خروجی؛ دادهٔ
 * ذخیره‌شده تغییر نمی‌کند.
 */
export function inferLegacyOrderMeta(title: string, content: string): NotificationMeta | null {
  const orderNumber = parseOrderNumber(content);
  if (orderNumber === null) return null;
  const t = title.trim();

  if (t === orderCreatedText(0).title) return { kind: "order", orderNumber, status: "pending" };
  if (t === paymentSuccessText(0).title) return { kind: "order", orderNumber, payment: "success" };
  if (t === paymentFailedText(0).title) return { kind: "order", orderNumber, payment: "failed" };

  for (const [status, statusTitle] of Object.entries(ORDER_STATUS_TITLES)) {
    if (statusTitle === t) {
      return { kind: "order", orderNumber, status: status as OrderStatus };
    }
  }
  return null;
}

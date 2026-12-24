import type { OrderStatus } from "@/lib/constants/order-status";

/**
 * وضعیت پول یک سفارش، همیشه از روی رکوردهای واقعی `Payment` (FIX-006).
 *
 * فیلدهای ذخیره‌شده `Order.paidAmount` و `Order.remainingAmount` برای این
 * کار قابل اتکا نیستند: پرداخت آنلاین آن‌ها را به‌روز نمی‌کند و
 * `remainingAmount` هنگام ساخت سفارش آنلاین «سهم در محل» یعنی صفر است.
 * هر جایی که پنل «پرداخت‌شده» یا «باقی‌مانده» نشان می‌دهد یا دریافت وجه
 * ثبت می‌کند باید از همین تابع بخواند.
 */

export interface BalancePayment {
  amount: number;
  walletAmount?: number | null;
  status: string;
}

export interface OrderBalance {
  /** پولی که واقعاً رسیده و برنگشته (درگاه، کیف پول و دریافت دستی). */
  paidAmount: number;
  /** پولی که هنوز باید برسد؛ برای سفارش لغو یا مرجوع‌شده صفر است. */
  remainingAmount: number;
  /** سفارش لغو یا مرجوع شده و دیگر نباید برایش پول گرفت. */
  isClosed: boolean;
  canReceive: boolean;
}

export function computeOrderBalance(
  order: { totalAmount: number; status: OrderStatus },
  payments: BalancePayment[],
): OrderBalance {
  const paidAmount = payments
    .filter((payment) => payment.status === "paid")
    .reduce((sum, payment) => sum + payment.amount + (payment.walletAmount ?? 0), 0);

  const isClosed = order.status === "cancelled" || order.status === "returned";
  const remainingAmount = isClosed ? 0 : Math.max(order.totalAmount - paidAmount, 0);

  return { paidAmount, remainingAmount, isClosed, canReceive: remainingAmount > 0 };
}

/** پیام رد شدن یک دریافت وجه، یا `null` اگر مجاز است. */
export function receiveRejectionReason(balance: OrderBalance, amount: number): string | null {
  if (balance.isClosed) return "این سفارش لغو یا مرجوع شده و دریافت وجه برای آن ممکن نیست";
  if (!balance.canReceive) return "مبلغ این سفارش کامل پرداخت شده است";
  if (amount > balance.remainingAmount) {
    return `مبلغ از باقی‌مانده سفارش (${balance.remainingAmount.toLocaleString("fa-IR")} تومان) بیشتر است`;
  }
  return null;
}

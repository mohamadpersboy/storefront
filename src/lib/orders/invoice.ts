import type { OrderStatus } from "@/lib/constants/order-status";
import { getZonedParts } from "@/lib/notifications/timezone";
import { computeOrderBalance } from "@/lib/payments/order-balance";
import { formatShipping, type OrderShippingMethod } from "@/lib/shipping/quote";
import { formatOrderDiscountLabel } from "@/lib/storefront/get-order-detail";
import { formatAddressLine } from "@/lib/utils/address";
import { formatToman, toPersianDigits } from "@/lib/utils/format";
import { formatJalali } from "@/lib/utils/jalali";
import { tomanAmountToWords } from "@/lib/utils/number-to-words";
import type { IOrderDiscount, IShippingAddress } from "@/models/Order";

/**
 * داده آماده فاکتور چاپی (FIX-060). تابع خالص؛ همه عددها از Snapshot سفارش و
 * رکوردهای واقعی Payment می‌آیند. یادداشت داخلی سفارش و نام کارمند عمداً در
 * نوع ورودی نیستند، چون همین فاکتور را مشتری هم می‌بیند.
 */

export type InvoiceState = "paid" | "partial" | "unpaid" | "cancelled" | "returned";

export const INVOICE_STATE_LABELS: Record<InvoiceState, string> = {
  paid: "پرداخت‌شده",
  partial: "پرداخت ناقص",
  unpaid: "پرداخت‌نشده",
  cancelled: "لغوشده",
  returned: "مرجوع‌شده",
};

const PAYMENT_LABELS: Record<string, string> = {
  zarinpal: "پرداخت آنلاین",
  sepehr: "پرداخت آنلاین",
  cash: "نقدی",
  pos: "کارتخوان",
  card_transfer: "کارت به کارت",
  check: "چک",
};

export interface InvoiceOrderInput {
  orderNumber: number;
  status: OrderStatus;
  createdAt: Date;
  items: {
    title: string;
    unit: string;
    colorName?: string | null;
    attributes?: { name: string; value: string }[] | null;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }[];
  shippingAddress: IShippingAddress;
  subtotal: number;
  shippingCost: number;
  shippingMethod?: OrderShippingMethod | null;
  discount?: IOrderDiscount | null;
  totalAmount: number;
}

export interface InvoicePaymentInput {
  amount: number;
  walletAmount?: number | null;
  status: string;
  provider?: string | null;
  method?: string | null;
  refId?: string | number | null;
}

export interface InvoiceContactInput {
  phone?: string;
  secondaryPhone?: string;
  address?: string;
}

export interface OrderInvoice {
  orderNumber: number;
  date: string;
  state: InvoiceState;
  seller: { phones: string[]; address: string };
  buyerName: string | null;
  recipient: { name: string; phone: string; address: string; postalCode: string };
  items: { title: string; details: string; quantity: number; unitPrice: number; lineTotal: number }[];
  totalQuantity: number;
  subtotal: number;
  discount: { label: string; amount: number } | null;
  shipping: { text: string; isFree: boolean };
  totalAmount: number;
  totalInWords: string;
  paidAmount: number;
  remainingAmount: number;
  payments: { label: string; amount: number; refId: string | null }[];
}

/** تاریخ شمسی به وقت تهران؛ سفارش ساعت یک بامداد نباید تاریخ روز قبل را بگیرد. */
export function invoiceDate(date: Date): string {
  const p = getZonedParts(date, "Asia/Tehran");
  return formatJalali(new Date(Date.UTC(p.year, p.month - 1, p.day)).toISOString());
}

function listPayments(payments: InvoicePaymentInput[]): OrderInvoice["payments"] {
  return payments
    .filter((p) => p.status === "paid")
    .flatMap((p) => [
      {
        label: PAYMENT_LABELS[p.method ?? ""] ?? PAYMENT_LABELS[p.provider ?? ""] ?? "پرداخت",
        amount: p.amount,
        refId: p.refId ? String(p.refId) : null,
      },
      { label: "کیف پول", amount: p.walletAmount ?? 0, refId: null },
    ])
    .filter((p) => p.amount > 0);
}

export function buildOrderInvoice(input: {
  order: InvoiceOrderInput;
  payments: InvoicePaymentInput[];
  contact: InvoiceContactInput | null;
  customerName?: string | null;
}): OrderInvoice {
  const { order, contact } = input;
  const balance = computeOrderBalance(order, input.payments);
  const state: InvoiceState = balance.isClosed
    ? (order.status as "cancelled" | "returned")
    : balance.remainingAmount === 0
      ? "paid"
      : balance.paidAmount > 0
        ? "partial"
        : "unpaid";

  // سفارش قدیمی روش ارسال ندارد؛ هزینه صفر آن مثل صفحه سفارش «رایگان» است.
  const shippingMethod = order.shippingMethod ?? (order.shippingCost === 0 ? "free" : null);
  const address = order.shippingAddress;
  const buyerName = input.customerName?.trim() || null;

  return {
    orderNumber: order.orderNumber,
    date: invoiceDate(order.createdAt),
    state,
    seller: {
      phones: [contact?.phone, contact?.secondaryPhone].filter((p): p is string => Boolean(p?.trim())),
      address: contact?.address?.trim() ?? "",
    },
    buyerName: buyerName === address.recipientName.trim() ? null : buyerName,
    recipient: {
      name: address.recipientName,
      phone: address.phoneNumber,
      address: [address.province, address.city, formatAddressLine(address)].filter(Boolean).join("، "),
      postalCode: address.postalCode ?? "",
    },
    items: order.items.map((item) => ({
      title: item.title,
      details: [
        item.unit,
        item.colorName ? `رنگ ${item.colorName}` : "",
        ...(item.attributes ?? []).filter((a) => a.name && a.value).map((a) => `${a.name}: ${a.value}`),
      ]
        .filter(Boolean)
        .map(toPersianDigits)
        .join("  •  "),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
    })),
    totalQuantity: order.items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: order.subtotal,
    discount:
      order.discount && order.discount.amount > 0
        ? {
            label: `${formatOrderDiscountLabel(order.discount)} (${toPersianDigits(order.discount.discountPercentage)}٪)`,
            amount: order.discount.amount,
          }
        : null,
    shipping: {
      text: formatShipping(shippingMethod, order.shippingCost, formatToman),
      isFree: shippingMethod === "free",
    },
    totalAmount: order.totalAmount,
    totalInWords: tomanAmountToWords(order.totalAmount),
    paidAmount: balance.paidAmount,
    remainingAmount: balance.remainingAmount,
    payments: balance.isClosed ? [] : listPayments(input.payments),
  };
}

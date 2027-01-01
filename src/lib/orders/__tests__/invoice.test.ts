import { describe, expect, it } from "vitest";
import { buildOrderInvoice, invoiceDate, type InvoiceOrderInput, type InvoicePaymentInput } from "@/lib/orders/invoice";

const order = (over: Partial<InvoiceOrderInput> = {}): InvoiceOrderInput => ({
  orderNumber: 10031,
  status: "confirmed",
  createdAt: new Date("2026-12-31T10:00:00Z"),
  items: [
    {
      title: "فرش",
      unit: "۱۲ متری",
      colorName: "کرم",
      attributes: [{ name: "شانه", value: "1200" }, { name: "تراکم", value: "" }],
      unitPrice: 1000,
      quantity: 3,
      lineTotal: 3000,
    },
  ],
  shippingAddress: {
    recipientName: "مریم",
    phoneNumber: "09120000000",
    province: "تهران",
    city: "ری",
    addressLine: "خیابان نمونه",
    plaque: "12",
    postalCode: "1234567890",
  },
  subtotal: 3000,
  shippingCost: 500,
  shippingMethod: "prepaid",
  discount: null,
  totalAmount: 3500,
  ...over,
});
const build = (o: InvoiceOrderInput, payments: InvoicePaymentInput[] = [], customerName: string | null = null) =>
  buildOrderInvoice({ order: o, payments, contact: null, customerName });

describe("فاکتور چاپی (FIX-060)", () => {
  it("تاریخ را به وقت تهران می‌نویسد، نه UTC", () => {
    expect(invoiceDate(new Date("2026-12-31T20:00:00Z"))).toBe("۱۴۰۵/۱۰/۱۰");
    expect(invoiceDate(new Date("2026-12-31T21:00:00Z"))).toBe("۱۴۰۵/۱۰/۱۱");
  });

  it("وضعیت پول را فقط از پرداخت‌های واقعی می‌گیرد", () => {
    expect(build(order()).state).toBe("unpaid");
    expect(build(order(), [{ amount: 3500, status: "failed" }]).state).toBe("unpaid");

    const partial = build(order(), [{ amount: 1000, status: "paid", method: "cash" }]);
    expect(partial).toMatchObject({ state: "partial", paidAmount: 1000, remainingAmount: 2500 });

    const paid = build(order(), [
      { amount: 3000, walletAmount: 500, status: "paid", provider: "sepehr", method: "sepehr", refId: 77 },
    ]);
    expect(paid.state).toBe("paid");
    expect(paid.payments).toEqual([
      { label: "پرداخت آنلاین", amount: 3000, refId: "77" },
      { label: "کیف پول", amount: 500, refId: null },
    ]);
  });

  it("پرداخت کامل از کیف پول ردیف صفر تومانی ندارد", () => {
    const invoice = build(order(), [{ amount: 0, walletAmount: 3500, status: "paid", provider: "zarinpal" }]);
    expect(invoice.payments).toEqual([{ label: "کیف پول", amount: 3500, refId: null }]);
  });

  it("سفارش لغو یا مرجوع‌شده مانده و فهرست پرداخت ندارد", () => {
    for (const status of ["cancelled", "returned"] as const) {
      const invoice = build(order({ status }), [{ amount: 3500, status: "paid", method: "cash" }]);
      expect(invoice).toMatchObject({ state: status, remainingAmount: 0, payments: [] });
    }
  });

  it("هزینه ارسال را با همان متن بقیه سایت می‌نویسد", () => {
    expect(build(order()).shipping).toEqual({ text: "پیش‌کرایه، ۵۰۰ تومان", isFree: false });
    expect(build(order({ shippingMethod: "postpaid", shippingCost: 0 })).shipping).toEqual({
      text: "پس‌کرایه، پرداخت هنگام تحویل",
      isFree: false,
    });
    expect(build(order({ shippingMethod: null, shippingCost: 0 })).shipping).toEqual({ text: "رایگان", isFree: true });
  });

  it("مشخصات کالا، نشانی، تخفیف و مبلغ به حروف", () => {
    const invoice = build(
      order({
        totalAmount: 3200,
        discount: { source: "coupon", amount: 300, discountPercentage: 10, coupon: null, couponCode: "EID", rewardType: null },
      }),
    );
    expect(invoice.items[0]!.details).toBe("۱۲ متری  •  رنگ کرم  •  شانه: ۱۲۰۰");
    expect(invoice.recipient.address).toBe("تهران، ری، خیابان نمونه، پلاک ۱۲");
    expect(invoice.discount).toEqual({ label: "تخفیف کد EID (۱۰٪)", amount: 300 });
    expect(invoice.totalInWords).toBe("سه هزار و دویست تومان");
    expect(invoice.totalQuantity).toBe(3);
  });

  it("نام خریدار فقط وقتی جدا می‌آید که با گیرنده فرق دارد", () => {
    expect(build(order(), [], "مریم").buyerName).toBeNull();
    expect(build(order(), [], "علی").buyerName).toBe("علی");
  });
});

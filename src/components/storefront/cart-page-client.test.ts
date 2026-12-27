import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CartPageClient } from "./cart-page-client";

vi.mock("next/navigation", () => ({
  usePathname: () => "/cart",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

type Cart = ComponentProps<typeof CartPageClient>["initialCart"];

const emptyCart: Cart = {
  id: "c1",
  items: [],
  cartTotal: 0,
  appliedCoupon: null,
  discountAmount: 0,
  paymentReward: null,
  shipping: null,
  grandTotal: 0,
  itemCount: 0,
  changes: [],
};

const item = {
  id: "i1",
  productId: "p1",
  productSlug: "farsh",
  variantId: "v1",
  title: "فرش آزمایشی",
  image: null,
  unit: "۱۲ متری",
  quantity: 1,
  unitPrice: 1000,
  finalUnitPrice: 1000,
  lineTotal: 1000,
  isAvailable: true,
  unavailableReason: null,
} as unknown as Cart["items"][number];

type PaymentReturn = ComponentProps<typeof CartPageClient>["paymentReturn"];

function render(cart: Cart, paymentReturn: PaymentReturn = null) {
  return renderToStaticMarkup(
    createElement(CartPageClient, { initialCart: cart, initialAddress: null, walletBalance: 0, paymentReturn }),
  );
}

describe("نوار پایین صفحه سبد خرید", () => {
  it("در سبد خالی نوار پایین سراسری دیده می‌شود", () => {
    const html = render(emptyCart);
    expect(html).toContain("سبد خرید شما خالی است");
    expect(html).toContain('href="/favorites"');
  });

  it("در سبد پر فقط نوار ثبت سفارش دیده می‌شود", () => {
    const html = render({ ...emptyCart, items: [item], cartTotal: 1000, grandTotal: 1000, itemCount: 1 });
    expect(html).toContain("ثبت نهایی سفارش");
    expect(html).not.toContain('href="/favorites"');
  });
});

describe("برگشت از پرداخت ناموفق (FIX-043)", () => {
  const cart = { ...emptyCart, items: [item], cartTotal: 1000, grandTotal: 1000, itemCount: 1 };

  it("هشدار بالای سبد پر و سبد خالی دیده می‌شود", () => {
    for (const c of [cart, emptyCart]) {
      expect(render(c, "failed")).toContain("پرداخت ناموفق بود و سفارشی ثبت نشد");
      expect(render(c, "refunded")).toContain("به کیف پول شما برگشت");
    }
  });

  it("بدون برگشت از پرداخت هشداری نیست", () => {
    expect(render(cart)).not.toContain('role="alert"');
  });
});

describe("هشدار تغییر قیمت یا تعداد (FIX-044)", () => {
  const cart = { ...emptyCart, items: [item], cartTotal: 1000, grandTotal: 1000, itemCount: 1 };

  it("پیام کلی و مقدار قبلی همان کالا دیده می‌شود", () => {
    const html = render({
      ...cart,
      changes: [{ itemId: "i1", previousPrice: 900, previousQuantity: 3 }],
    });
    expect(html).toContain("لطفاً بعد از بررسی مجدد، برای پرداخت اقدام نمایید");
    expect(html).toContain("۹۰۰");
    expect(html).toContain("قبلاً ۳ عدد بود");
  });

  it("بدون تغییر پیامی نیست", () => {
    expect(render(cart)).not.toContain("بررسی مجدد");
  });
});

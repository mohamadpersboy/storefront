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

function render(cart: Cart) {
  return renderToStaticMarkup(
    createElement(CartPageClient, { initialCart: cart, initialAddress: null, walletBalance: 0 }),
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

import { describe, expect, it } from "vitest";
import {
  applyManualShippingCost,
  formatShipping,
  quoteShipping,
  toItemShippingMethod,
  type ShippingRules,
} from "./quote";

const rules: ShippingRules = {
  freeShippingEnabled: true,
  freeShippingThreshold: 5_000_000,
  prepaidShippingCost: 200_000,
};

describe("quoteShipping", () => {
  it("همه پیش‌کرایه: مبلغ ثابت فقط یک بار", () => {
    const quote = quoteShipping({
      itemMethods: ["prepaid", "prepaid", "prepaid"],
      goodsAmount: 1_000_000,
      rules,
    });
    expect(quote).toEqual({
      method: "prepaid",
      cost: 200_000,
      isMixed: false,
      remainingToFree: 4_000_000,
    });
  });

  it("همه پس‌کرایه: چیزی اضافه نمی‌شود", () => {
    const quote = quoteShipping({ itemMethods: ["postpaid"], goodsAmount: 1_000_000, rules });
    expect(quote).toMatchObject({ method: "postpaid", cost: 0, isMixed: false });
  });

  it("ترکیبی: کل سفارش پس‌کرایه", () => {
    const quote = quoteShipping({
      itemMethods: ["prepaid", "postpaid"],
      goodsAmount: 1_000_000,
      rules,
    });
    expect(quote).toMatchObject({ method: "postpaid", cost: 0, isMixed: true });
  });

  it("مرز دقیق ارسال رایگان، حتی با کالای پس‌کرایه", () => {
    const at = (goodsAmount: number) =>
      quoteShipping({ itemMethods: ["prepaid", "postpaid"], goodsAmount, rules });
    expect(at(5_000_000)).toEqual({
      method: "free",
      cost: 0,
      isMixed: false,
      remainingToFree: null,
    });
    expect(at(4_999_999)).toMatchObject({ method: "postpaid", remainingToFree: 1 });
  });

  it("کلید خاموش: رایگان نمی‌شود و مبلغ باقی‌مانده ندارد", () => {
    const quote = quoteShipping({
      itemMethods: ["prepaid"],
      goodsAmount: 9_000_000,
      rules: { ...rules, freeShippingEnabled: false },
    });
    expect(quote).toMatchObject({ method: "prepaid", cost: 200_000, remainingToFree: null });
  });

  it("بدون مبلغ معتبر، پیش‌کرایه صفر تومانی ساخته نمی‌شود", () => {
    for (const prepaidShippingCost of [null, 0, -1, 10.5]) {
      const quote = quoteShipping({
        itemMethods: ["prepaid"],
        goodsAmount: 1_000,
        rules: { ...rules, prepaidShippingCost },
      });
      expect(quote).toMatchObject({ method: "postpaid", cost: 0, isMixed: false });
    }
  });

  it("محصول قدیمی بدون روش ارسال، پس‌کرایه است", () => {
    expect(toItemShippingMethod(undefined)).toBe("postpaid");
    expect(toItemShippingMethod(null)).toBe("postpaid");
    expect(toItemShippingMethod("prepaid")).toBe("prepaid");
  });
});

describe("applyManualShippingCost", () => {
  const quote = quoteShipping({ itemMethods: ["postpaid"], goodsAmount: 1_000, rules });

  it("خالی یعنی همان قانون", () => {
    expect(applyManualShippingCost(quote, null)).toBe(quote);
    expect(applyManualShippingCost(quote, undefined)).toBe(quote);
  });

  it("عدد مدیر جای قانون را می‌گیرد", () => {
    expect(applyManualShippingCost(quote, 350_000)).toMatchObject({ method: "prepaid", cost: 350_000 });
    expect(applyManualShippingCost(quote, 0)).toMatchObject({ method: "free", cost: 0 });
  });
});

describe("formatShipping", () => {
  const money = (amount: number) => `${amount} تومان`;

  it("پس‌کرایه هرگز رایگان یا صفر تومان نوشته نمی‌شود", () => {
    expect(formatShipping("postpaid", 0, money)).toBe("پس‌کرایه، پرداخت هنگام تحویل");
  });

  it("روش‌های دیگر و سفارش قدیمی", () => {
    expect(formatShipping("free", 0, money)).toBe("رایگان");
    expect(formatShipping("prepaid", 200_000, money)).toBe("پیش‌کرایه، 200000 تومان");
    expect(formatShipping(null, 50_000, money)).toBe("50000 تومان");
  });
});

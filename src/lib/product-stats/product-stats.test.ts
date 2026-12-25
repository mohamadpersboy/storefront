import { describe, expect, it } from "vitest";
import { getTehranDayRange, tehranDayKey } from "@/lib/dashboard/tehran-period";
import { isBotUserAgent } from "@/lib/product-stats/bots";
import { findLowSales, findWantedOutOfStock } from "@/lib/product-stats/insights";
import { filterAndSortProducts } from "@/lib/product-stats/list-view";
import { parseStatRange, type ProductStatRow, type SizeStatRow } from "@/lib/product-stats/types";
import { productActivitySchema } from "@/lib/validations/product-activity";

const size = (over: Partial<SizeStatRow> = {}): SizeStatRow => ({
  id: "s", label: "۱۲ متری", details: null, color: null, stock: 5, isActive: true,
  views: 0, favorites: 0, cartAdds: 0, purchases: 0, ...over,
});
const product = (over: Partial<ProductStatRow> = {}): ProductStatRow => ({
  id: "p", title: "فرش", slug: "p", imageUrl: null, status: "published", stock: 5, sizes: [size()],
  views: 0, favorites: 0, cartAdds: 0, purchases: 0, ...over,
});

describe("روز و بازه به وقت تهران", () => {
  it("روز در نیمه‌شب تهران عوض می‌شود", () => {
    expect(tehranDayKey(new Date("2026-12-25T20:29:59Z"))).toBe("2026-12-25");
    expect(tehranDayKey(new Date("2026-12-25T20:30:00Z"))).toBe("2026-12-26");
  });
  it("چهارده روز با خود امروز", () => {
    const range = getTehranDayRange(new Date("2026-12-25T12:00:00Z"), 14);
    expect([range.fromKey, range.toKey]).toEqual(["2026-12-12", "2026-12-25"]);
    expect(range.from.toISOString()).toBe("2026-12-11T20:30:00.000Z");
  });
  it("بازه نامعتبر همان دو هفته است", () => {
    expect([parseStatRange("7"), parseStatRange("30"), parseStatRange("999"), parseStatRange(["7"]), parseStatRange(undefined)]).toEqual([7, 30, 14, 14, 14]);
  });
});

describe("خزنده", () => {
  it.each([null, "", "Googlebot/2.1", "Mozilla/5.0 HeadlessChrome/140", "curl/8"])("%s شمرده نمی‌شود", (ua) => {
    expect(isBotUserAgent(ua)).toBe(true);
  });
  it.each([
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 13; CUBOT P80) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36",
  ])("گوشی واقعی شمرده می‌شود", (ua) => {
    expect(isBotUserAgent(ua)).toBe(false);
  });
});

describe("ورودی ثبت", () => {
  const id = "a".repeat(24);
  it("انتخاب اندازه بدون اندازه رد می‌شود", () => {
    expect(productActivitySchema.safeParse({ event: "select", productId: id }).success).toBe(false);
    expect(productActivitySchema.safeParse({ event: "select", productId: id, variantId: id }).success).toBe(true);
    expect(productActivitySchema.safeParse({ event: "view", productId: id, variantId: null }).success).toBe(true);
    expect(productActivitySchema.safeParse({ event: "cartAdds", productId: id }).success).toBe(false);
  });
});

describe("زیاد دیده شده ولی کم خریده شده", () => {
  it("فقط محصول موجود، بالاتر از میانگین و کم‌فروش", () => {
    const rows = [
      product({ id: "low", views: 100, purchases: 2 }),
      product({ id: "sells", views: 100, purchases: 3 }),
      product({ id: "empty", views: 100, stock: 0 }),
      product({ id: "deleted", views: 100, status: "deleted" }),
      product({ id: "quiet", views: 20 }),
      product({ id: "none" }),
    ];
    expect(findLowSales(rows).map((r) => r.productId)).toEqual(["low"]);
  });
  it("با بازدید کم نتیجه نمی‌گیرد", () => {
    expect(findLowSales([product({ views: 9 })])).toEqual([]);
    expect(findLowSales([])).toEqual([]);
  });
});

describe("پرطرفدار ولی ناموجود", () => {
  it("اندازه ناموجودِ خواسته‌شده را جدا از کل محصول نشان می‌دهد", () => {
    const rows = [
      product({ id: "a", sizes: [size({ id: "x", stock: 0, favorites: 1, cartAdds: 1, views: 1 }), size({ id: "y", favorites: 9 })] }),
      product({ id: "b", stock: 0, favorites: 4 }),
      product({ id: "c", stock: 0, favorites: 1 }),
      product({ id: "d", sizes: [size({ stock: 0, isActive: false, favorites: 9 }), size({ stock: null, isActive: false, favorites: 9 })] }),
      product({ id: "e", stock: 0, status: "draft", favorites: 9 }),
    ];
    expect(findWantedOutOfStock(rows).map((r) => [r.id, r.sizeLabel])).toEqual([["b", null], ["a:x", "۱۲ متری"]]);
  });
});

describe("فهرست", () => {
  it("جستجو با حروف عربی و مرتب‌سازی موجودی", () => {
    const rows = [product({ id: "1", title: "فرش کاشی", stock: 9 }), product({ id: "2", title: "فرش کاشی دو", stock: 0 }), product({ id: "3", title: "گلیم" })];
    expect(filterAndSortProducts(rows, " كاشي ", "stock").map((r) => r.id)).toEqual(["2", "1"]);
  });
});

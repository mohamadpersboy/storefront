import { describe, expect, it } from "vitest";
import { restockedVariantIds, variantAvailability } from "./back-in-stock";
import { backInStockText } from "./templates";

const product = (stock: Record<string, number>, extra = {}) => ({
  status: "published",
  deletedAt: null,
  variants: Object.entries(stock).map(([_id, n]) => ({ _id, stock: n, isActive: true })),
  ...extra,
});
const restocked = (before: ReturnType<typeof product>, after: ReturnType<typeof product>) =>
  restockedVariantIds(variantAvailability(before), variantAvailability(after));

describe("تشخیص اندازه‌ای که دوباره موجود شد (FIX-023)", () => {
  it("فقط همان اندازه‌ای که از صفر بالا آمده", () => {
    expect(restocked(product({ a: 0, b: 3, c: 0 }), product({ a: 2, b: 9, c: 0 }))).toEqual(["a"]);
  });

  it("اندازه تازه، کم شدن موجودی و محصول منتشرنشده اعلان ندارند", () => {
    expect(restocked(product({ a: 1 }), product({ a: 1, b: 5 }))).toEqual([]);
    expect(restocked(product({ a: 5 }), product({ a: 0 }))).toEqual([]);
    expect(restocked(product({ a: 0 }), product({ a: 5 }, { status: "draft" }))).toEqual([]);
    expect(restocked(product({ a: 0 }), product({ a: 5 }, { deletedAt: new Date() }))).toEqual([]);
  });

  it("فعال شدن اندازه یا انتشار دوباره محصول هم آن را قابل خرید می‌کند", () => {
    const inactive = product({}, { variants: [{ _id: "a", stock: 5, isActive: false }] });
    expect(restocked(inactive, product({ a: 5 }))).toEqual(["a"]);
    expect(restocked(product({ a: 5 }, { status: "archived" }), product({ a: 5 }))).toEqual(["a"]);
  });

  it("متن، محصول و همه اندازه‌ها را نام می‌برد", () => {
    expect(backInStockText("فرش افشان", ["۶ متری"]).content).toBe("فرش افشان\nاندازه موجود شده: ۶ متری");
    expect(backInStockText("فرش افشان", ["۶ متری کرم", "۱۲ متری"]).content).toBe(
      "فرش افشان\nاندازه‌های موجود شده: ۶ متری کرم، ۱۲ متری",
    );
  });
});

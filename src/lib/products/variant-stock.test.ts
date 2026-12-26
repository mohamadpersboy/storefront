import { describe, expect, it } from "vitest";
import { resolveVariantStock } from "./variant-stock";

const resolve = (stock: number, initialStock: number | undefined, live: number | undefined) => {
  const { variants, conflicts } = resolveVariantStock(
    [{ id: "a", unit: "تخته", stock, initialStock }],
    [{ _id: "a", stock: live }],
  );
  return { stock: variants[0]!.stock, conflicts };
};

describe("resolveVariantStock", () => {
  it("عدد دست‌نخورده: موجودی فعلی انبار", () => {
    expect(resolve(5, 5, 3)).toEqual({ stock: 3, conflicts: [] });
    expect(resolve(5, 5, undefined)).toEqual({ stock: 0, conflicts: [] });
  });

  it("عدد تازه مدیر، انبار بی‌تغییر یا از قبل برابر همان عدد", () => {
    expect(resolve(9, 5, 5)).toEqual({ stock: 9, conflicts: [] });
    expect(resolve(3, 5, 3)).toEqual({ stock: 3, conflicts: [] });
  });

  it("هر دو عوض شده‌اند: تعارض با عدد فعلی", () => {
    expect(resolve(9, 5, 3).conflicts).toEqual([{ id: "a", unit: "تخته", stock: 3 }]);
  });

  it("بدون initialStock یا با شناسه ناشناس همان عدد ارسالی می‌ماند و فیلد کمکی حذف می‌شود", () => {
    expect(resolve(9, undefined, 3)).toEqual({ stock: 9, conflicts: [] });
    const { variants, conflicts } = resolveVariantStock(
      [{ id: "x", unit: "تخته", stock: 4, initialStock: 1 }],
      [{ _id: "a", stock: 3 }],
    );
    expect(variants).toEqual([{ id: "x", unit: "تخته", stock: 4 }]);
    expect(conflicts).toEqual([]);
  });
});

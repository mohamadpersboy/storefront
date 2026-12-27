import { describe, expect, it } from "vitest";
import { diffCartLine } from "@/lib/cart/cart-changes";

const line = { quantity: 2, finalUnitPrice: 1000, isAvailable: true };

describe("diffCartLine (FIX-044)", () => {
  it.each([
    ["بدون تغییر", line, line, null],
    ["قیمت بیشتر", line, { ...line, finalUnitPrice: 1200 }, { previousPrice: 1000 }],
    ["قیمت کمتر", line, { ...line, finalUnitPrice: 900 }, { previousPrice: 1000 }],
    ["تعداد کم شده", line, { ...line, quantity: 1 }, { previousQuantity: 2 }],
    [
      "ناموجود شده",
      line,
      { ...line, finalUnitPrice: 0, isAvailable: false },
      { becameUnavailable: true },
    ],
    ["قیمت قبلی نامشخص", { ...line, finalUnitPrice: 0 }, line, null],
    ["از قبل ناموجود", { ...line, isAvailable: false }, { ...line, isAvailable: false }, null],
  ])("%s", (_name, before, after, expected) => {
    expect(diffCartLine("i1", before, after)).toEqual(expected && { itemId: "i1", ...expected });
  });
});

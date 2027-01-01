import { describe, expect, it } from "vitest";
import { resolveSwipeDirection } from "./hero-swipe";

describe("resolveSwipeDirection (FIX-057)", () => {
  it("راست به چپ و بالا به پایین پادساعت‌گرد است", () => {
    expect(resolveSwipeDirection(-80, 5, 400)).toBe(1);
    expect(resolveSwipeDirection(5, 80, 400)).toBe(1);
  });

  it("چپ به راست و پایین به بالا ساعت‌گرد است", () => {
    expect(resolveSwipeDirection(80, -5, 400)).toBe(-1);
    expect(resolveSwipeDirection(-5, -80, 400)).toBe(-1);
  });

  it("در حرکت کج، محور بزرگ‌تر تعیین می‌کند", () => {
    expect(resolveSwipeDirection(60, 90, 400)).toBe(1);
    expect(resolveSwipeDirection(90, 60, 400)).toBe(-1);
  });

  it("حرکت کوتاه فقط وقتی سریع باشد قبول است", () => {
    expect(resolveSwipeDirection(-25, 0, 50)).toBe(1);
    expect(resolveSwipeDirection(-25, 0, 500)).toBeNull();
    expect(resolveSwipeDirection(-8, 0, 5)).toBeNull();
    expect(resolveSwipeDirection(0, 0, 0)).toBeNull();
  });
});

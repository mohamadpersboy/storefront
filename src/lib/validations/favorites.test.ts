import { describe, expect, it } from "vitest";
import { guestFavoritesSchema, toggleFavoriteSchema } from "./favorites";

describe("toggleFavoriteSchema", () => {
  it("accepts a valid 24-char hex ObjectId", () => {
    const result = toggleFavoriteSchema.safeParse({ productId: "507f1f77bcf86cd799439011" });
    expect(result.success).toBe(true);
  });

  it("rejects a missing productId", () => {
    const result = toggleFavoriteSchema.safeParse({});
    expect(result.success).toBe(false);
  });

  it("rejects a productId that is too short", () => {
    const result = toggleFavoriteSchema.safeParse({ productId: "abc123" });
    expect(result.success).toBe(false);
  });

  it("rejects a productId with non-hex characters", () => {
    const result = toggleFavoriteSchema.safeParse({ productId: "zzzzzzzzzzzzzzzzzzzzzzzz" });
    expect(result.success).toBe(false);
  });

  it("rejects a non-string productId", () => {
    const result = toggleFavoriteSchema.safeParse({ productId: 12345 });
    expect(result.success).toBe(false);
  });
});

describe("guestFavoritesSchema", () => {
  const id = "507f1f77bcf86cd799439011";
  const ok = (productIds: unknown) => guestFavoritesSchema.safeParse({ productIds }).success;

  it("فقط ۱ تا ۱۰۰ شناسهٔ معتبر را می‌پذیرد", () => {
    expect([ok([id]), ok(Array(100).fill(id))]).toEqual([true, true]);
    expect([ok([]), ok(Array(101).fill(id)), ok([id, "x"]), ok([{ $ne: null }]), ok(id)]).toEqual(
      Array(5).fill(false),
    );
  });
});

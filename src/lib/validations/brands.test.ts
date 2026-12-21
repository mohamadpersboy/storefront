import { describe, expect, it } from "vitest";
import { createBrandSchema, updateBrandSchema } from "./brands";

const validPayload = {
  name: "کاشان",
  slug: "kashan",
};

describe("createBrandSchema", () => {
  it("accepts a minimal valid payload", () => {
    const result = createBrandSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
  });

  it("accepts an optional square image + showOnHomepage", () => {
    const result = createBrandSchema.safeParse({
      ...validPayload,
      imageUrl: `${(process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "")}/brands/00000000-0000-4000-8000-000000000001.webp`,
      imagePublicId: "brands/00000000-0000-4000-8000-000000000001.webp",
      showOnHomepage: true,
    });
    expect(result.success).toBe(true);
  });

  it("rejects an invalid imageUrl", () => {
    const result = createBrandSchema.safeParse({
      ...validPayload,
      imageUrl: "not-a-url",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a products-folder image", () => {
    const base = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");
    const result = createBrandSchema.safeParse({
      ...validPayload,
      imageUrl: base + "/products/00000000-0000-4000-8000-000000000001.webp",
      imagePublicId: "products/00000000-0000-4000-8000-000000000001.webp",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a null image (no image set)", () => {
    const result = createBrandSchema.safeParse({
      ...validPayload,
      imageUrl: null,
      imagePublicId: null,
    });
    expect(result.success).toBe(true);
  });

  it("rejects a name shorter than 2 characters", () => {
    const result = createBrandSchema.safeParse({ ...validPayload, name: "ک" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid slug", () => {
    const result = createBrandSchema.safeParse({ ...validPayload, slug: "کاشان" });
    expect(result.success).toBe(false);
  });
});

describe("updateBrandSchema", () => {
  it("accepts a partial payload with only showOnHomepage", () => {
    const result = updateBrandSchema.safeParse({ showOnHomepage: false });
    expect(result.success).toBe(true);
  });

  it("accepts a partial payload with only sortOrder", () => {
    const result = updateBrandSchema.safeParse({ sortOrder: 3 });
    expect(result.success).toBe(true);
  });

  it("accepts an empty object", () => {
    const result = updateBrandSchema.safeParse({});
    expect(result.success).toBe(true);
  });
});

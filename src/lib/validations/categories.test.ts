import { describe, expect, it } from "vitest";
import { createCategorySchema, updateCategorySchema } from "./categories";

const validPayload = {
  name: "فرش ماشینی",
  slug: "farsh-mashini",
};

describe("createCategorySchema", () => {
  it("accepts a minimal valid payload", () => {
    const result = createCategorySchema.safeParse(validPayload);
    expect(result.success).toBe(true);
  });

  it("accepts an optional homepage image + showOnHomepage", () => {
    const result = createCategorySchema.safeParse({
      ...validPayload,
      imageUrl: `${(process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "")}/categories/00000000-0000-4000-8000-000000000001.webp`,
      imagePublicId: "categories/00000000-0000-4000-8000-000000000001.webp",
      showOnHomepage: true,
    });
    expect(result.success).toBe(true);
  });

  it("rejects an invalid imageUrl", () => {
    const result = createCategorySchema.safeParse({
      ...validPayload,
      imageUrl: "not-a-url",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a brands-folder image", () => {
    const base = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");
    const result = createCategorySchema.safeParse({
      ...validPayload,
      imageUrl: base + "/brands/00000000-0000-4000-8000-000000000001.webp",
      imagePublicId: "brands/00000000-0000-4000-8000-000000000001.webp",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a null image (no image set)", () => {
    const result = createCategorySchema.safeParse({
      ...validPayload,
      imageUrl: null,
      imagePublicId: null,
    });
    expect(result.success).toBe(true);
  });
});

describe("updateCategorySchema", () => {
  it("accepts a partial payload with only showOnHomepage", () => {
    const result = updateCategorySchema.safeParse({ showOnHomepage: false });
    expect(result.success).toBe(true);
  });

  it("accepts an empty object", () => {
    const result = updateCategorySchema.safeParse({});
    expect(result.success).toBe(true);
  });
});

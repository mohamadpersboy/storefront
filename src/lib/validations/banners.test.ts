import { describe, expect, it } from "vitest";
import { createBannerSchema, updateBannerSchema } from "./banners";

const base = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");
const imageKey = "banners/00000000-0000-4000-8000-000000000001.webp";
const validPayload = {
  title: "جشنواره پاییزه فرش",
  href: "/categories",
  imageUrl: `${base}/${imageKey}`,
  imagePublicId: imageKey,
};

describe("createBannerSchema", () => {
  it("accepts a valid payload", () => {
    const result = createBannerSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
  });

  it("accepts a banner without title and subtitle (FIX-046)", () => {
    const withoutTitle = { ...validPayload, title: undefined };
    expect(createBannerSchema.safeParse(withoutTitle).success).toBe(true);
    expect(createBannerSchema.safeParse({ ...withoutTitle, title: null, subtitle: null }).success).toBe(true);
    expect(createBannerSchema.parse({ ...withoutTitle, title: "  " }).title).toBe("");
  });

  it("rejects a title longer than 80 characters", () => {
    const result = createBannerSchema.safeParse({ ...validPayload, title: "ج".repeat(81) });
    expect(result.success).toBe(false);
  });

  it("rejects an href that is neither relative nor absolute", () => {
    const result = createBannerSchema.safeParse({ ...validPayload, href: "categories" });
    expect(result.success).toBe(false);
  });

  it("accepts an absolute http(s) href", () => {
    const result = createBannerSchema.safeParse({
      ...validPayload,
      href: "https://example.com/deal",
    });
    expect(result.success).toBe(true);
  });

  it("rejects an invalid imageUrl", () => {
    const result = createBannerSchema.safeParse({ ...validPayload, imageUrl: "not-a-url" });
    expect(result.success).toBe(false);
  });

  it("rejects a media key owned by another section", () => {
    const result = createBannerSchema.safeParse({
      ...validPayload,
      imageUrl: `${base}/products/00000000-0000-4000-8000-000000000001.webp`,
      imagePublicId: "products/00000000-0000-4000-8000-000000000001.webp",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a null subtitle/ctaLabel", () => {
    const result = createBannerSchema.safeParse({
      ...validPayload,
      subtitle: null,
      ctaLabel: null,
    });
    expect(result.success).toBe(true);
  });
});

describe("updateBannerSchema", () => {
  it("accepts a partial payload with only isActive", () => {
    // عنوان نباید با ویرایش جزئی پاک شود.
    expect(updateBannerSchema.parse({ isActive: false })).toEqual({ isActive: false });
  });

  it("accepts a partial payload with only sortOrder", () => {
    const result = updateBannerSchema.safeParse({ sortOrder: 3 });
    expect(result.success).toBe(true);
  });

  it("accepts an empty object", () => {
    const result = updateBannerSchema.safeParse({});
    expect(result.success).toBe(true);
  });
});

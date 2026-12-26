import { describe, expect, it } from "vitest";
import { changedImageFields } from "@/lib/media/image-form-fields";
import { updateBrandSchema } from "@/lib/validations/brands";
import { createCategorySchema, updateCategorySchema } from "@/lib/validations/categories";

const base = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");
const saved = (folder: string) => `${base}/${folder}/00000000-0000-4000-8000-000000000001.webp`;
const upload = (folder: string) => {
  const imagePublicId = `${folder}/00000000-0000-4000-8000-000000000002.webp`;
  return { imageUrl: `${base}/${imagePublicId}`, imagePublicId, imageBlurDataUrl: null };
};
const removed = { imageUrl: null, imagePublicId: null, imageBlurDataUrl: null };

describe.each([
  ["brands", updateBrandSchema],
  ["categories", updateCategorySchema],
] as const)("changedImageFields for %s (FIX-037)", (folder, schema) => {
  const untouched = { imageUrl: saved(folder), imagePublicId: null, imageBlurDataUrl: "data:x" };

  it("leaves an untouched image out, so the server accepts the edit", () => {
    expect(schema.safeParse({ name: "کاشان", ...untouched }).success).toBe(false);
    const fields = changedImageFields(untouched, untouched.imageUrl);
    expect(fields).toEqual({});
    const parsed = schema.safeParse({ name: "کاشان", ...fields });
    expect(parsed.success).toBe(true);
    expect(parsed.data).not.toHaveProperty("imageUrl");
  });

  it("sends a new image and a removal in full", () => {
    for (const image of [upload(folder), removed]) {
      const fields = changedImageFields(image, untouched.imageUrl);
      expect(fields).toEqual(image);
      expect(schema.safeParse({ name: "کاشان", ...fields }).success).toBe(true);
    }
  });
});

it("creating without an image sends no image fields", () => {
  const fields = changedImageFields(removed, undefined);
  expect(fields).toEqual({});
  expect(createCategorySchema.safeParse({ name: "دستباف", slug: "d", ...fields }).success).toBe(true);
});

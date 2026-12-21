import { describe, expect, it } from "vitest";
import { createBankSchema, updateBankSchema } from "./banks";

describe("createBankSchema", () => {
  it("accepts a valid payload", () => {
    const result = createBankSchema.safeParse({ name: "بانک ملت" });
    expect(result.success).toBe(true);
  });

  it("rejects a name shorter than 2 characters", () => {
    const result = createBankSchema.safeParse({ name: "م" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid logo URL", () => {
    const result = createBankSchema.safeParse({ name: "بانک ملت", logoUrl: "not-a-url" });
    expect(result.success).toBe(false);
  });

  it("accepts a null logo", () => {
    const result = createBankSchema.safeParse({ name: "بانک ملت", logoUrl: null, logoPublicId: null });
    expect(result.success).toBe(true);
  });

  it("accepts a logo only from the banks upload folder", () => {
    const base = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");
    const key = "banks/00000000-0000-4000-8000-000000000001.webp";
    expect(createBankSchema.safeParse({ name: "بانک ملت", logoUrl: base + "/" + key, logoPublicId: key }).success).toBe(true);
    expect(createBankSchema.safeParse({
      name: "بانک ملت",
      logoUrl: base + "/products/00000000-0000-4000-8000-000000000001.webp",
      logoPublicId: "products/00000000-0000-4000-8000-000000000001.webp",
    }).success).toBe(false);
  });
});

describe("updateBankSchema", () => {
  it("accepts a partial payload with only isActive", () => {
    const result = updateBankSchema.safeParse({ isActive: false });
    expect(result.success).toBe(true);
  });

  it("accepts an empty object", () => {
    const result = updateBankSchema.safeParse({});
    expect(result.success).toBe(true);
  });
});

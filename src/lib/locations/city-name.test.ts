import { describe, expect, it } from "vitest";
import { createCitySchema, updateCitySchema } from "@/lib/validations/cities";
import { cityNameKey, normalizeCityName } from "./city-name";

describe("normalizeCityName", () => {
  it("converts Arabic letters and collapses spaces and ZWNJ", () => {
    expect(normalizeCityName("  علي\u200cآباد   كتول ")).toBe("علی آباد کتول");
  });
});

describe("cityNameKey", () => {
  it("treats spelling variants of one city as equal", () => {
    const key = cityNameKey("قائم شهر");
    expect(cityNameKey("قائم\u200cشهر")).toBe(key);
    expect(cityNameKey("قایمشهر")).toBe(key);
  });

  it("keeps different cities different", () => {
    expect(cityNameKey("گلوگاه")).not.toBe(cityNameKey("گلوگاه (بابل)"));
  });
});

describe("city schemas", () => {
  it("rejects short names after normalization, bad ids and empty updates", () => {
    const provinceId = "a".repeat(24);
    expect(createCitySchema.safeParse({ provinceId, name: " ق " }).success).toBe(false);
    expect(createCitySchema.safeParse({ provinceId: "x", name: "قم" }).success).toBe(false);
    expect(createCitySchema.safeParse({ provinceId, name: " قم " }).data?.name).toBe("قم");
    expect(updateCitySchema.safeParse({}).success).toBe(false);
    expect(updateCitySchema.safeParse({ isActive: false }).success).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { getOfferLabel } from "./product-offer-label";

const amazingOffer = { startAt: "2026-12-30T00:00:00.000Z", endAt: "2026-12-31T00:00:00.000Z" };

describe("getOfferLabel (FIX-050)", () => {
  it("پیشنهاد فروشنده بر شگفت‌انگیز مقدم است", () => {
    expect(getOfferLabel({ isSellerPick: true, amazingOffer })?.text).toBe("پیشنهاد فروشنده");
  });

  it("هر کدام تنها باشد، برچسب خودش را دارد و بدون هیچ‌کدام برچسبی نیست", () => {
    expect(getOfferLabel({ isSellerPick: true, amazingOffer: null })?.text).toBe("پیشنهاد فروشنده");
    expect(getOfferLabel({ amazingOffer })?.text).toBe("پیشنهاد شگفت‌انگیز");
    expect(getOfferLabel({ amazingOffer: null })).toBeNull();
  });
});

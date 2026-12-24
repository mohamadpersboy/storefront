import { describe, expect, it } from "vitest";
import { checkoutSchema } from "./checkout";

function baseBody(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    shippingAddress: {
      recipientName: "علی رضایی",
      phoneNumber: "09121234567",
      province: "تهران",
      city: "تهران",
      addressLine: "خیابان ولیعصر",
  plaque: "5",
      postalCode: "1234567890",
    },
    paymentMethod: "online",
    ...overrides,
  };
}

describe("checkoutSchema", () => {
  it("accepts a minimal valid payload with defaults applied", () => {
    const result = checkoutSchema.safeParse(baseBody());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.useWallet).toBe(false);
      expect(result.data.notes).toBe("");
    }
  });

  it("پرداخت آنلاین با کیف پول را می‌پذیرد", () => {
    expect(checkoutSchema.parse(baseBody({ useWallet: true })).useWallet).toBe(true);
  });

  it.each(["cash", "split", "crypto", undefined])(
    "روش پرداخت «%s» را با پیام روشن رد می‌کند",
    (paymentMethod) => {
      const result = checkoutSchema.safeParse(baseBody({ paymentMethod }));
      expect(result.success).toBe(false);
      expect(result.error?.flatten().fieldErrors.paymentMethod?.[0]).toContain("فقط پرداخت آنلاین");
    },
  );

  it("درصد بیعانه مرورگر را دور می‌اندازد", () => {
    expect(checkoutSchema.parse(baseBody({ prepaymentPercent: 1 }))).not.toHaveProperty(
      "prepaymentPercent",
    );
  });

  it("هزینه ارسال مرورگر را دور می‌اندازد", () => {
    const result = checkoutSchema.parse(baseBody({ shippingCost: 5 }));
    expect(result).not.toHaveProperty("shippingCost");
  });

  it("روش ارسال نامعتبر را رد می‌کند", () => {
    const result = checkoutSchema.safeParse(baseBody({ expectedShippingMethod: "drone" }));
    expect(result.success).toBe(false);
  });

  it("rejects an invalid shippingAddress", () => {
    const result = checkoutSchema.safeParse(
      baseBody({ shippingAddress: { ...baseBody().shippingAddress, province: "" } }),
    );
    expect(result.success).toBe(false);
  });
});

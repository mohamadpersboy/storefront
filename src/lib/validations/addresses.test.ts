import { describe, expect, it } from "vitest";
import { createAddressSchema, updateAddressSchema } from "./addresses";
import { formatAddressLine } from "@/lib/utils/address";
import { Address } from "@/models/Address";
import { Order } from "@/models/Order";

const VALID_ADDRESS = {
  addressType: "home" as const,
  recipientName: "علی محمدی",
  phoneNumber: "09121234567",
  province: "تهران",
  city: "تهران",
  addressLine: "خیابان ولیعصر، کوچه یکم",
  plaque: "5",
  postalCode: "1234567890",
};

describe("createAddressSchema", () => {
  it("accepts a valid home address", () => {
    const result = createAddressSchema.safeParse(VALID_ADDRESS);
    expect(result.success).toBe(true);
  });

  it("accepts a work address without a custom title", () => {
    const result = createAddressSchema.safeParse({ ...VALID_ADDRESS, addressType: "work" });
    expect(result.success).toBe(true);
  });

  it("accepts optional latitude/longitude/isDefault", () => {
    const result = createAddressSchema.safeParse({
      ...VALID_ADDRESS,
      latitude: 35.7,
      longitude: 51.4,
      isDefault: true,
    });
    expect(result.success).toBe(true);
  });

  it("accepts an 'other' address when a custom title is provided", () => {
    const result = createAddressSchema.safeParse({
      ...VALID_ADDRESS,
      addressType: "other",
      customTitle: "خانه مادربزرگ",
    });
    expect(result.success).toBe(true);
  });

  it("rejects an 'other' address without a custom title", () => {
    const result = createAddressSchema.safeParse({ ...VALID_ADDRESS, addressType: "other" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid addressType", () => {
    const result = createAddressSchema.safeParse({ ...VALID_ADDRESS, addressType: "office" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid phone number", () => {
    const result = createAddressSchema.safeParse({ ...VALID_ADDRESS, phoneNumber: "12345" });
    expect(result.success).toBe(false);
  });

  it("rejects a missing province", () => {
    const rest = { ...VALID_ADDRESS } as Partial<typeof VALID_ADDRESS>;
    delete rest.province;
    const result = createAddressSchema.safeParse(rest);
    expect(result.success).toBe(false);
  });
});

describe("updateAddressSchema", () => {
  it("accepts a partial payload with only isDefault", () => {
    const result = updateAddressSchema.safeParse({ isDefault: true });
    expect(result.success).toBe(true);
  });

  it("still rejects an invalid field when provided", () => {
    const result = updateAddressSchema.safeParse({ phoneNumber: "invalid" });
    expect(result.success).toBe(false);
  });

  it("rejects switching to 'other' without a custom title", () => {
    const result = updateAddressSchema.safeParse({ addressType: "other" });
    expect(result.success).toBe(false);
  });

  // «پیش‌فرض کن» فقط isDefault می‌فرستد؛ نباید پلاک/طبقه/واحد ذخیره‌شده را پاک کند.
  it("does not add plaque/floor/unit to a partial payload", () => {
    expect(updateAddressSchema.parse({ isDefault: true })).toEqual({ isDefault: true });
  });

  it("lets the user clear floor/unit but not plaque", () => {
    expect(updateAddressSchema.parse({ floor: "", unit: "" })).toEqual({ floor: "", unit: "" });
    expect(updateAddressSchema.safeParse({ plaque: " " }).success).toBe(false);
  });
});

describe("plaque / floor / unit", () => {
  it("floor and unit are optional, plaque is required", () => {
    expect(createAddressSchema.safeParse(VALID_ADDRESS).success).toBe(true);
    for (const plaque of [undefined, "", "  "]) {
      const result = createAddressSchema.safeParse({ ...VALID_ADDRESS, plaque });
      expect(result.error?.flatten().fieldErrors.plaque).toEqual(["پلاک الزامی است"]);
    }
  });

  it("accept text and store Persian digits as ASCII", () => {
    const parsed = createAddressSchema.parse({
      ...VALID_ADDRESS,
      plaque: " ۱۲/۱ ",
      floor: "همکف",
      unit: "٥",
    });
    expect(parsed).toMatchObject({ plaque: "12/1", floor: "همکف", unit: "5" });
  });

  it("reject more than 10 characters", () => {
    expect(createAddressSchema.safeParse({ ...VALID_ADDRESS, plaque: "12345678901" }).success).toBe(false);
  });

  it("are kept by the order and address models", () => {
    const extra = { plaque: "12", floor: "3", unit: "5" };
    expect(new Address({ ...VALID_ADDRESS, ...extra }).toObject()).toMatchObject(extra);
    expect(new Order({ shippingAddress: { ...VALID_ADDRESS, ...extra } }).toObject().shippingAddress).toMatchObject(extra);
  });

  it("are shown after the address, only when filled", () => {
    const addressLine = "زنجان، سعدی جنوبی";
    expect(formatAddressLine({ addressLine })).toBe(addressLine);
    expect(formatAddressLine({ addressLine, plaque: "12", floor: "", unit: "5" })).toBe(
      "زنجان، سعدی جنوبی، پلاک ۱۲، واحد ۵",
    );
  });
});

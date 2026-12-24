import mongoose, { Schema, type Model } from "mongoose";
import type { ShippingRules } from "@/lib/shipping/quote";

const SINGLETON_ID = "shipping-settings";

/**
 * تنظیمات ارسال فروشگاه — Singleton، هم‌الگو با `DiscountSettings`.
 * آستانه ارسال رایگان و مبلغ ثابت پیش‌کرایه؛ هر دو در محاسبه واقعی
 * سبد و سفارش استفاده می‌شوند (`src/lib/shipping/quote.ts`).
 *
 * `freeShippingEnabled` عمداً پیش‌فرض `false` است — تا کارفرما
 * خودش صریحاً این قابلیت را با یک مبلغ واقعی فعال نکند، Storefront
 * هرگز ادعای «ارسال رایگان» نمی‌کند (نه یک وعده ساختگی که کسی
 * تصمیمش را نگرفته).
 */
export interface IShippingSettings {
  _id: string;
  freeShippingEnabled: boolean;
  freeShippingThreshold: number;
  /** مبلغ ثابت پیش‌کرایه برای کل سفارش؛ `null` یعنی هنوز تعیین نشده. */
  prepaidShippingCost: number | null;
  updatedAt: Date;
}

const ShippingSettingsSchema = new Schema<IShippingSettings>(
  {
    _id: { type: String, default: SINGLETON_ID },
    freeShippingEnabled: { type: Boolean, default: false },
    freeShippingThreshold: { type: Number, default: 500000, min: 0 },
    prepaidShippingCost: { type: Number, default: null, min: 1 },
  },
  { timestamps: { createdAt: false, updatedAt: true } },
);

type ShippingSettingsModel = Model<IShippingSettings>;

export const ShippingSettings: ShippingSettingsModel =
  (mongoose.models.ShippingSettings as ShippingSettingsModel) ||
  mongoose.model<IShippingSettings, ShippingSettingsModel>(
    "ShippingSettings",
    ShippingSettingsSchema,
  );

/**
 * Returns the single settings document, creating it with safe
 * (disabled) defaults on first read — findOneAndUpdate + upsert makes
 * first access atomic (هم‌الگو با `getDiscountSettings`).
 */
export async function getShippingSettings() {
  return ShippingSettings.findOneAndUpdate(
    { _id: SINGLETON_ID },
    { $setOnInsert: { _id: SINGLETON_ID } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
}

/** قانون ارسال برای محاسبه؛ سند قدیمی بدون مبلغ پیش‌کرایه هم درست خوانده می‌شود. */
export async function getShippingRules(): Promise<ShippingRules> {
  const settings = await getShippingSettings();
  return {
    freeShippingEnabled: settings.freeShippingEnabled,
    freeShippingThreshold: settings.freeShippingThreshold,
    prepaidShippingCost: settings.prepaidShippingCost ?? null,
  };
}

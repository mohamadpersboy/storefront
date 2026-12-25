import mongoose, { Schema, type Model } from "mongoose";

const SINGLETON_ID = "referral-settings";

/**
 * تنظیمات سیستم «دعوت دوستان» — Singleton، هم‌الگو با
 * `DiscountSettings`/`ShippingSettings`. پاداش درصدی از هر
 * خرید تحویل‌شده دوستان است و با تأیید مالک به کیف پول می‌رود.
 *
 * `enabled` عمداً پیش‌فرض `false` است — دقیقاً همان اصل
 * `ShippingSettings.freeShippingEnabled`: تا کارفرما خودش صریحاً
 * فعالش نکند، Storefront هرگز وعده «دعوت کن، جایزه بگیر» ساختگی
 * نشان نمی‌دهد.
 */
export interface IReferralSettings {
  _id: string;
  enabled: boolean;
  /** حداکثر تعداد دعوتی که هر کاربر می‌تواند ثبت کند — `null` یعنی نامحدود. */
  maxReferralsPerUser: number | null;
  /** درصد پاداش از هر خرید دوستان (بعد از تخفیف، بدون ارسال)؛ صفر یعنی هنوز تعیین نشده. */
  rewardPercentage: number;
  /** خرید هر دوست تا چند ماه بعد از ثبت‌نامش پاداش دارد — `null` یعنی همیشه. */
  rewardMonths: number | null;
  updatedAt: Date;
}

const ReferralSettingsSchema = new Schema<IReferralSettings>(
  {
    _id: { type: String, default: SINGLETON_ID },
    enabled: { type: Boolean, default: false },
    maxReferralsPerUser: { type: Number, default: null, min: 1 },
    rewardPercentage: { type: Number, default: 0, min: 0, max: 100 },
    rewardMonths: { type: Number, default: null, min: 1 },
  },
  { timestamps: { createdAt: false, updatedAt: true } },
);

type ReferralSettingsModel = Model<IReferralSettings>;

export const ReferralSettings: ReferralSettingsModel =
  (mongoose.models.ReferralSettings as ReferralSettingsModel) ||
  mongoose.model<IReferralSettings, ReferralSettingsModel>(
    "ReferralSettings",
    ReferralSettingsSchema,
  );

/** هم‌الگو با `getShippingSettings` — upsert Atomic، پیش‌فرض غیرفعال. */
export async function getReferralSettings() {
  return ReferralSettings.findOneAndUpdate(
    { _id: SINGLETON_ID },
    { $setOnInsert: { _id: SINGLETON_ID } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
}

/** برنامه فقط وقتی به مشتری نشان داده می‌شود که روشن باشد و درصد داشته باشد. */
export function isReferralProgramActive(
  settings: Pick<IReferralSettings, "enabled" | "rewardPercentage"> | null | undefined,
): boolean {
  return Boolean(settings?.enabled) && (settings?.rewardPercentage ?? 0) > 0;
}

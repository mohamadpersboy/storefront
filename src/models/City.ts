import mongoose, { Schema, type Model, type HydratedDocument, type Types } from "mongoose";

/**
 * `import` = از فایل Excel، `manual` = افزوده‌شده در Dashboard. فقط شهر
 * دستی قابل حذف است؛ شهر فایل با Import بعدی دوباره ساخته می‌شد. اسناد
 * قدیمی بدون این فیلد، `import` هستند (مقدار پیش‌فرض).
 */
export const CITY_SOURCES = ["import", "manual"] as const;
export type CitySource = (typeof CITY_SOURCES)[number];

export interface ICity {
  name: string;
  code: string; // کد شهر — منبع Import (بند ۳ سند Audit)
  province: Types.ObjectId; // ref Province
  isActive: boolean;
  source: CitySource;
  /** نام به‌صورت دستی ویرایش شده؛ Import بعدی نباید آن را بازنویسی کند. */
  nameLocked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type CityDocument = HydratedDocument<ICity>;

const CitySchema = new Schema<ICity>(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, unique: true },
    province: { type: Schema.Types.ObjectId, ref: "Province", required: true },
    isActive: { type: Boolean, default: true },
    source: { type: String, enum: CITY_SOURCES, default: "import" },
    nameLocked: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// جستجوی شهرهای یک استان (مورد اصلی استفاده در Address Dropdown) باید
// Index داشته باشد — بدون آن هر درخواست یک Collection Scan کامل می‌شود.
CitySchema.index({ province: 1, name: 1 });

type CityModel = Model<ICity>;

export const City: CityModel =
  (mongoose.models.City as CityModel) ||
  mongoose.model<ICity, CityModel>("City", CitySchema);

import mongoose, { Schema, type Model, type Types } from "mongoose";

/**
 * شمارش روزانه یک محصول (FIX-024). `variant: null` یعنی خود محصول، بدون اندازه.
 * در ردیف اندازه، `views` تعداد دفعه‌هایی است که مشتری آن اندازه را انتخاب کرده.
 *
 * فقط عدد نگه داشته می‌شود؛ هیچ نشانه‌ای از بازدیدکننده ذخیره نمی‌شود.
 */
export interface IProductDailyStat {
  _id: Types.ObjectId;
  product: Types.ObjectId; // ref Product
  variant: Types.ObjectId | null;
  /** روز میلادی به وقت تهران، `YYYY-MM-DD`. */
  day: string;
  views: number;
  favorites: number;
  cartAdds: number;
  createdAt: Date;
}

const count = { type: Number, default: 0, min: 0 };

const ProductDailyStatSchema = new Schema<IProductDailyStat>(
  {
    product: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    variant: { type: Schema.Types.ObjectId, default: null },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    views: count,
    favorites: count,
    cartAdds: count,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ProductDailyStatSchema.index({ product: 1, variant: 1, day: 1 }, { unique: true });
ProductDailyStatSchema.index({ day: 1 });
/** پیدا کردن شروع ثبت آمار. */
ProductDailyStatSchema.index({ createdAt: 1 });

export const ProductDailyStat: Model<IProductDailyStat> =
  (mongoose.models.ProductDailyStat as Model<IProductDailyStat>) ||
  mongoose.model<IProductDailyStat>("ProductDailyStat", ProductDailyStatSchema);

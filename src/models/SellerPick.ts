import mongoose, { Schema, type Model, type Types } from "mongoose";

/**
 * «پیشنهاد فروشنده»: یک ردیف برای هر محصولی که مدیر انتخاب کرده است.
 * جدا از `Product` است تا ذخیره فرم محصول انتخاب یا ترتیب را عوض نکند.
 */
export interface ISellerPick {
  product: Types.ObjectId;
  /** عدد کوچک‌تر زودتر نمایش داده می‌شود. */
  sortOrder: number;
  createdAt: Date;
}

const SellerPickSchema = new Schema<ISellerPick>(
  {
    product: { type: Schema.Types.ObjectId, ref: "Product", required: true, unique: true },
    sortOrder: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const SellerPick: Model<ISellerPick> =
  (mongoose.models.SellerPick as Model<ISellerPick>) ||
  mongoose.model<ISellerPick>("SellerPick", SellerPickSchema);

import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/**
 * درخواست «موجود شد خبرم کن» برای یک اندازهٔ ناموجود. یک‌بارمصرف است: بعد از
 * ساخته شدن اعلان حذف می‌شود (`lib/notifications/back-in-stock.ts`).
 */
export interface IStockAlert {
  user: Types.ObjectId;
  product: Types.ObjectId;
  /** `_id` داخل `Product.variants`؛ مثل `AmazingOffer.variantId` بدون ref. */
  variantId: Types.ObjectId;
  createdAt: Date;
}

export type StockAlertDocument = HydratedDocument<IStockAlert>;

const StockAlertSchema = new Schema<IStockAlert>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    product: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

StockAlertSchema.index({ user: 1, product: 1, variantId: 1 }, { unique: true });
StockAlertSchema.index({ product: 1, variantId: 1 });

type StockAlertModel = Model<IStockAlert>;

export const StockAlert: StockAlertModel =
  (mongoose.models.StockAlert as StockAlertModel) ||
  mongoose.model<IStockAlert, StockAlertModel>("StockAlert", StockAlertSchema);

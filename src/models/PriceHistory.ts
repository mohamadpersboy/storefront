import mongoose, { Schema, type Model, type Types } from "mongoose";

/** از لحظه `at` به بعد، مشتری همین مبلغ (تومان) را می‌پرداخت. */
export interface IPricePoint {
  at: Date;
  price: number;
}

/**
 * تاریخچه واقعی قیمت یک اندازه (FIX-022). یک سند برای هر Variant و `_id`
 * همان شناسه Variant است، پس دو سند برای یک اندازه ممکن نیست.
 *
 * `points` فقط تغییرها را دارد. تا `syncedAt` قطعی است؛ بعد از آن از قیمت و
 * شگفت‌انگیزهای فعلی حساب می‌شود (`src/lib/price-history`).
 */
export interface IPriceHistory {
  _id: Types.ObjectId;
  product: Types.ObjectId; // ref Product
  points: IPricePoint[];
  syncedAt: Date;
}

const PriceHistorySchema = new Schema<IPriceHistory>({
  _id: { type: Schema.Types.ObjectId, required: true },
  product: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
  points: {
    type: [new Schema<IPricePoint>({ at: { type: Date, required: true }, price: { type: Number, required: true, min: 0 } }, { _id: false })],
    default: [],
  },
  syncedAt: { type: Date, required: true },
});

export const PriceHistory: Model<IPriceHistory> =
  (mongoose.models.PriceHistory as Model<IPriceHistory>) ||
  mongoose.model<IPriceHistory>("PriceHistory", PriceHistorySchema);

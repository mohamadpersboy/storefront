import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/**
 * نشانی اعلان یک مرورگر یا گوشی (Web Push). هر دستگاه فقط مال یک کاربر است:
 * کسی که آخرین بار روی آن دستگاه اعلان را روشن کرده یا وارد شده.
 */
export interface IPushSubscription {
  user: Types.ObjectId;
  /** نشانی محرمانه دستگاه نزد گوگل، اپل و ...؛ هرگز لاگ نشود. */
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: Date;
  updatedAt: Date;
}

export type PushSubscriptionDocument = HydratedDocument<IPushSubscription>;

const PushSubscriptionSchema = new Schema<IPushSubscription>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    endpoint: { type: String, required: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
  },
  { timestamps: true },
);

PushSubscriptionSchema.index({ endpoint: 1 }, { unique: true });
PushSubscriptionSchema.index({ user: 1, updatedAt: -1 });

type PushSubscriptionModel = Model<IPushSubscription>;

export const PushSubscription: PushSubscriptionModel =
  (mongoose.models.PushSubscription as PushSubscriptionModel) ||
  mongoose.model<IPushSubscription, PushSubscriptionModel>(
    "PushSubscription",
    PushSubscriptionSchema,
  );

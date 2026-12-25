import mongoose, { Schema, type Model, type HydratedDocument, type Types } from "mongoose";

/**
 * یک رکورد به‌ازای هر «دعوت‌شده». پاداش اینجا ذخیره نمی‌شود: از
 * سفارش‌های تحویل‌شده حساب می‌شود (`lib/referrals/rewards.ts`) و بعد از
 * پرداخت در `ReferralPayout` می‌ماند. `createdAt` روز دعوت است و مهلت
 * پاداش از آن شمرده می‌شود.
 *
 * هر کاربر حداکثر یک‌بار می‌تواند «دعوت‌شده» باشد (Index یکتا روی
 * `invitee`) — معرف او همیشه همان اولین کد رفرالی است که در ثبت‌نام
 * استفاده کرده.
 */
export interface IReferral {
  referrer: Types.ObjectId; // ref User — دعوت‌کننده
  invitee: Types.ObjectId; // ref User — دعوت‌شده
  code: string; // Snapshot کد رفرال در لحظه ثبت‌نام (اگر بعداً چیزی تغییر کند، تاریخچه درست بماند)
  createdAt: Date;
  updatedAt: Date;
}

export type ReferralDocument = HydratedDocument<IReferral>;

const ReferralSchema = new Schema<IReferral>(
  {
    referrer: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    invitee: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    code: { type: String, required: true, uppercase: true, trim: true },
  },
  { timestamps: true },
);

type ReferralModel = Model<IReferral>;

export const Referral: ReferralModel =
  (mongoose.models.Referral as ReferralModel) ||
  mongoose.model<IReferral, ReferralModel>("Referral", ReferralSchema);

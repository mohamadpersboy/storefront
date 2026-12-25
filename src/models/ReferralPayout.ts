import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export interface IReferralPayoutLine {
  invitee: Types.ObjectId; // ref User
  order: Types.ObjectId; // ref Order
  orderNumber: number;
  /** مبلغ کالاها بعد از تخفیف و بدون ارسال؛ فقط برای پنل، هرگز برای دعوت‌کننده. */
  base: number;
  reward: number;
}

/**
 * پاداش واریزشده یک دعوت‌کننده برای یک دوره. فقط با تأیید مالک در پنل
 * و هم‌زمان با واریز به کیف پول ساخته می‌شود؛ پس Snapshot است و تغییر
 * بعدی درصد یا مرجوعی سفارش آن را عوض نمی‌کند.
 */
export interface IReferralPayout {
  /** کلید دوره؛ نگاه کنید `lib/referrals/period.ts`. */
  period: string;
  referrer: Types.ObjectId; // ref User
  amount: number;
  percentage: number;
  lines: IReferralPayoutLine[];
  paidBy: Types.ObjectId; // ref User
  createdAt: Date;
  updatedAt: Date;
}

export type ReferralPayoutDocument = HydratedDocument<IReferralPayout>;

const LineSchema = new Schema<IReferralPayoutLine>(
  {
    invitee: { type: Schema.Types.ObjectId, ref: "User", required: true },
    order: { type: Schema.Types.ObjectId, ref: "Order", required: true },
    orderNumber: { type: Number, required: true },
    base: { type: Number, required: true, min: 0 },
    reward: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const ReferralPayoutSchema = new Schema<IReferralPayout>(
  {
    period: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    referrer: { type: Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true, min: 1 },
    percentage: { type: Number, required: true, min: 0, max: 100 },
    lines: { type: [LineSchema], default: [] },
    paidBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

// هر دعوت‌کننده در هر دوره فقط یک بار پاداش می‌گیرد.
ReferralPayoutSchema.index({ period: 1, referrer: 1 }, { unique: true });

type ReferralPayoutModel = Model<IReferralPayout>;

export const ReferralPayout: ReferralPayoutModel =
  (mongoose.models.ReferralPayout as ReferralPayoutModel) ||
  mongoose.model<IReferralPayout, ReferralPayoutModel>("ReferralPayout", ReferralPayoutSchema);

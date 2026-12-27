import mongoose, { Schema, type Model, type HydratedDocument, type Types } from "mongoose";
import mongoosePaginate from "mongoose-paginate-v2";
import type { PaginateModel } from "mongoose";
import "mongoose-paginate-v2";
import type { OrderStatus } from "@/lib/constants/order-status";
import { ORDER_STATUSES } from "@/lib/constants/order-status";
import { ORDER_SHIPPING_METHODS, type OrderShippingMethod } from "@/lib/shipping/quote";

export type PaymentMethod = "online" | "cash" | "split";

export interface IOrderItem {
  product: Types.ObjectId;
  variantId: Types.ObjectId;
  // Snapshot at order time — product/variant can change or be deleted
  // later without corrupting historical orders.
  title: string;
  unit: string;
  colorName: string | null;
  attributes: Array<{ name: string; value: string }>;
  unitPrice: number; // final price per unit at the time of order (after variant discount)
  quantity: number;
  lineTotal: number; // unitPrice * quantity
}

export interface IShippingAddress {
  recipientName: string;
  phoneNumber: string;
  province: string;
  city: string;
  addressLine: string;
  // اختیاری — سفارش‌های قدیمی این سه فیلد را ندارند.
  plaque?: string;
  floor?: string;
  unit?: string;
  postalCode: string;
  // اختیاری — اگر ادمین موقعیت را روی نقشه نشان انتخاب کند پر می‌شود
  // (بند ۵ سند Audit). سفارش‌های قدیمی این دو فیلد را ندارند.
  latitude?: number;
  longitude?: number;
}

export interface IOrderStatusHistoryEntry {
  status: OrderStatus;
  changedAt: Date;
  changedBy: Types.ObjectId;
  note?: string;
}

/**
 * Snapshot of whichever discount (Coupon or automatic Payment Reward —
 * never both, see §41) applied at order time. Kept as a snapshot, not
 * a live reference, so a Coupon being edited or deleted later never
 * changes the historical record of what a past order actually paid
 * (§31).
 */
export interface IOrderDiscount {
  source: "coupon" | "payment_reward";
  amount: number;
  discountPercentage: number;
  coupon: Types.ObjectId | null;
  couponCode: string | null;
  rewardType: "online" | "mixed" | null;
}

/**
 * سفارشی که از سبد مشتری ساخته شده ولی هنوز پولش نرسیده است (FIX-043):
 *  - `awaiting_payment`: مشتری در صفحه بانک است؛ کالا و کد تخفیف برایش کنار است.
 *  - `released`: پرداخت نشد؛ کالا و کد تخفیف آزاد شده‌اند.
 * نبود فیلد (یا `null`) یعنی سفارش واقعی و ثبت‌شده.
 */
export type CheckoutState = "awaiting_payment" | "released";

export interface IOrder {
  orderNumber: number;
  customer: Types.ObjectId;
  items: IOrderItem[];
  shippingAddress: IShippingAddress;
  subtotal: number; // sum of lineTotals before shipping
  shippingCost: number;
  /** روش ارسال هنگام ثبت سفارش؛ سفارش‌های قبل از FIX-004 مقدار ندارند. */
  shippingMethod?: OrderShippingMethod | null;
  discount: IOrderDiscount | null;
  totalAmount: number; // subtotal + shippingCost - (discount?.amount ?? 0), never negative
  paymentMethod: PaymentMethod;
  prepaymentPercent: number; // 0-100; 100 for 'online', 0 for 'cash', admin-set for 'split'
  prepaymentAmount: number;
  remainingAmount: number;
  // مجموع واقعی مبالغ دریافت‌شده — از جمع Paymentهای فعال (غیر
  // returned/failed/cancelled) این سفارش محاسبه می‌شود، نه یک عدد
  // ثابتِ زمان ساخت سفارش. فقط توسط
  // `recalculateOrderPaymentTotals` (Master Prompt — Financial
  // Management، Phase ۲) نوشته می‌شود؛ برای سفارش‌هایی که هرگز
  // Payment دستی/چک روی آن‌ها ثبت نشده، ۰ باقی می‌ماند و به معنای
  // «هنوز محاسبه نشده» نیست — یعنی remainingAmount قدیمی (زمان ساخت)
  // دست‌نخورده می‌ماند، دقیقاً طبق تصمیم مستندشده که موفقیت پرداخت
  // آنلاین بدون دخالت این فیلد جدید ثبت می‌شود.
  paidAmount: number;
  /**
   * Claim اتمیک «شروع پرداخت» (فقط یک شروع پرداخت هم‌زمان برای هر سفارش).
   * فقط مالک Token آن را آزاد می‌کند؛ Claim کهنه (TTL) قابل تصاحب است.
   * افزایشی: نبود فیلد = null = بدون Claim.
   */
  paymentInitiationToken?: string | null;
  paymentInitiationStartedAt?: Date | null;
  /** شناسه Payment در حال ساخت؛ برای بازیابی کسر یتیم کیف پول بعد از کرش. */
  paymentInitiationPaymentId?: Types.ObjectId | null;
  checkoutState?: CheckoutState | null;
  /** پایان مهلت پرداخت؛ فقط برای `awaiting_payment`. */
  checkoutExpiresAt?: Date | null;
  status: OrderStatus;
  statusHistory: IOrderStatusHistoryEntry[];
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

export type OrderDocument = HydratedDocument<IOrder>;

const OrderItemSchema = new Schema<IOrderItem>(
  {
    product: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true },
    unit: { type: String, required: true },
    colorName: { type: String, default: null },
    attributes: {
      type: [{ name: String, value: String }],
      default: [],
    },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const ShippingAddressSchema = new Schema<IShippingAddress>(
  {
    recipientName: { type: String, required: true, trim: true },
    phoneNumber: { type: String, required: true, trim: true },
    province: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    addressLine: { type: String, required: true, trim: true },
    plaque: { type: String, trim: true, maxlength: 10 },
    floor: { type: String, trim: true, maxlength: 10 },
    unit: { type: String, trim: true, maxlength: 10 },
    postalCode: { type: String, required: true, trim: true },
    latitude: { type: Number, required: false },
    longitude: { type: Number, required: false },
  },
  { _id: false },
);

const OrderStatusHistorySchema = new Schema<IOrderStatusHistoryEntry>(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    changedAt: { type: Date, required: true, default: Date.now },
    changedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    note: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const OrderDiscountSchema = new Schema<IOrderDiscount>(
  {
    source: { type: String, enum: ["coupon", "payment_reward"], required: true },
    amount: { type: Number, required: true, min: 0 },
    discountPercentage: { type: Number, required: true, min: 0, max: 100 },
    coupon: { type: Schema.Types.ObjectId, ref: "Coupon", default: null },
    couponCode: { type: String, default: null },
    rewardType: { type: String, enum: ["online", "mixed"], default: null },
  },
  { _id: false },
);

const OrderSchema = new Schema<IOrder>(
  {
    orderNumber: { type: Number, required: true, unique: true },
    customer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    items: {
      type: [OrderItemSchema],
      validate: {
        validator: (v: IOrderItem[]) => v.length >= 1,
        message: "سفارش باید حداقل یک قلم داشته باشد",
      },
    },
    shippingAddress: { type: ShippingAddressSchema, required: true },
    subtotal: { type: Number, required: true, min: 0 },
    shippingCost: { type: Number, default: 0, min: 0 },
    shippingMethod: { type: String, enum: [...ORDER_SHIPPING_METHODS, null], default: null },
    discount: { type: OrderDiscountSchema, default: null },
    totalAmount: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ["online", "cash", "split"],
      required: true,
    },
    prepaymentPercent: { type: Number, required: true, min: 0, max: 100 },
    prepaymentAmount: { type: Number, required: true, min: 0 },
    remainingAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    paymentInitiationToken: { type: String, default: null },
    paymentInitiationStartedAt: { type: Date, default: null },
    paymentInitiationPaymentId: { type: Schema.Types.ObjectId, default: null },
    checkoutState: { type: String, enum: ["awaiting_payment", "released", null], default: null },
    checkoutExpiresAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ORDER_STATUSES,
      default: "pending",
      index: true,
    },
    statusHistory: { type: [OrderStatusHistorySchema], default: [] },
    notes: { type: String, trim: true, default: "" },
  },
  { timestamps: true },
);

/**
 * گزینه خواندن برای کد پرداخت، تا سفارش پرداخت‌نشده سبد را هم ببیند. هیچ
 * صفحه یا گزارشی نباید از آن استفاده کند.
 */
export const INCLUDE_UNREGISTERED = { includeUnregistered: true } as const;

/** فقط سفارش ثبت‌شده؛ سند قدیمی بدون فیلد هم با `null` پیدا می‌شود. */
export const REGISTERED_ORDER_FILTER = { checkoutState: null } as const;

// سفارش پرداخت‌نشده سبد به‌طور پیش‌فرض در هیچ خواندنی دیده نمی‌شود، تا صفحه یا
// گزارش تازه هم آن را ناخواسته نشان ندهد. `$lookup` از مجموعه دیگر و
// `findOneAndUpdate`/`updateOne` از این فیلتر رد نمی‌شوند. `paginate` با فیلتر خالی هم تعداد را بدون
// آن می‌شمارد؛ `REGISTERED_ORDER_FILTER` را صریح بدهید.
OrderSchema.pre(["find", "findOne", "countDocuments", "distinct"], function () {
  if (!this.getOptions().includeUnregistered) this.where(REGISTERED_ORDER_FILTER);
});
OrderSchema.pre("aggregate", function () {
  if (!(this.options as { includeUnregistered?: boolean }).includeUnregistered) {
    this.pipeline().unshift({ $match: REGISTERED_ORDER_FILTER });
  }
});

OrderSchema.plugin(mongoosePaginate);

type OrderModel = Model<IOrder> & PaginateModel<IOrder>;

export const Order: OrderModel =
  (mongoose.models.Order as OrderModel) ||
  mongoose.model<IOrder, OrderModel>("Order", OrderSchema);

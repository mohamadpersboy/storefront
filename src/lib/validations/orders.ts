import { z } from "zod";
import { toEnglishDigits } from "@/lib/utils/format";
import { ORDER_STATUSES } from "@/lib/constants/order-status";

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
export const phoneNumberRegex = /^09\d{9}$/;

export const findOrCreateCustomerSchema = z.object({
  phoneNumber: z.string().trim().regex(phoneNumberRegex, "شماره موبایل معتبر نیست"),
  fullName: z.string().trim().optional(),
});

const orderItemInputSchema = z.object({
  productId: z.string().regex(objectIdRegex, "محصول معتبر نیست"),
  variantId: z.string().regex(objectIdRegex, "Variant معتبر نیست"),
  quantity: z.number().int().min(1, "تعداد باید حداقل ۱ باشد"),
});

/** پلاک الزامی؛ طبقه و واحد اختیاری. `default` ندارند تا PATCH جزئی آدرس مقدار قبلی را پاک نکند. */
const addressUnitField = (label: string, min = 0) =>
  z
    .string({ message: `${label} الزامی است` })
    .trim()
    .min(min, `${label} الزامی است`)
    .max(10, `${label} حداکثر ۱۰ نویسه است`)
    .transform(toEnglishDigits);

export const shippingAddressSchema = z.object({
  recipientName: z.string().trim().min(2, "نام گیرنده الزامی است"),
  phoneNumber: z.string().trim().regex(phoneNumberRegex, "شماره موبایل معتبر نیست"),
  province: z.string().trim().min(2, "استان الزامی است"),
  city: z.string().trim().min(2, "شهر الزامی است"),
  addressLine: z.string().trim().min(5, "آدرس کامل الزامی است"),
  plaque: addressUnitField("پلاک", 1),
  floor: addressUnitField("طبقه").optional(),
  unit: addressUnitField("واحد").optional(),
  postalCode: z.string().trim().min(5, "کد پستی معتبر نیست"),
  // اختیاری — از Map Picker نشان پر می‌شود (بند ۵ سند Audit)
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

export const createOrderSchema = z.object({
  customerId: z.string().regex(objectIdRegex, "مشتری معتبر نیست"),
  items: z.array(orderItemInputSchema).min(1, "سفارش باید حداقل یک قلم داشته باشد"),
  shippingAddress: shippingAddressSchema,
  /** خالی یعنی قانون ارسال؛ عدد یعنی مدیر هزینه را خودش تعیین کرده است. */
  shippingCost: z.number().int().min(0).nullable().optional(),
  paymentMethod: z.enum(["online", "cash", "split"]),
  prepaymentPercent: z.number().min(0).max(100).optional(),
  couponCode: z.string().trim().max(30).optional(),
  notes: z.string().trim().optional().default(""),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES as [string, ...string[]]),
  note: z.string().trim().max(500).optional(),
});

export const ordersListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(100).transform(toEnglishDigits).optional(),
  status: z.enum(ORDER_STATUSES as [string, ...string[]]).optional(),
});

import { z } from "zod";
import { ORDER_SHIPPING_METHODS } from "@/lib/shipping/quote";
import { shippingAddressSchema } from "@/lib/validations/orders";

export const checkoutSchema = z.object({
  shippingAddress: shippingAddressSchema,
  // مشتری فقط آنلاین می‌پردازد (با یا بدون کیف پول). نقدی و بیعانه فقط در
  // سفارش دستی پنل و با تصمیم مدیر ممکن است.
  paymentMethod: z.literal("online", {
    error: "از سبد خرید فقط پرداخت آنلاین ممکن است. صفحه را تازه کنید و دوباره ثبت کنید.",
  }),
  // هزینه ارسال عمداً ورودی نیست؛ فقط سرور آن را حساب می‌کند. این دو
  // مقدار چیزی است که مشتری در سبد دیده و فقط با محاسبه سرور مقایسه
  // می‌شود. اختیاری‌اند تا صفحه قدیمیِ باز، پیام روشن بگیرد.
  expectedTotal: z.number().min(0).optional(),
  expectedShippingMethod: z.enum(ORDER_SHIPPING_METHODS).optional(),
  // پرداخت ترکیبی: تا سقف موجودی واقعی کیف پول مشتری از مبلغ سفارش
  // کسر می‌شود، فقط باقیمانده به درگاه می‌رود.
  useWallet: z.boolean().optional().default(false),
  notes: z.string().trim().max(1000).optional().default(""),
});

import { connectToDatabase } from "@/lib/db/connect";
import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { addCartItemSchema } from "@/lib/validations/cart";
import { getOrCreateCart, recalculateCart, saveCartKeepingSeenPrices, serializeCart } from "@/lib/cart/cart-service";
import { getOwnHolds } from "@/lib/orders/checkout-order";
import { ROLES } from "@/lib/constants/rbac";
import { recordProductStatSafe } from "@/lib/product-stats/record";
import { Product } from "@/models/Product";
import type { ICartItem } from "@/models/Cart";

export async function POST(request: Request) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  const json = await request.json().catch(() => null);
  const parsed = addCartItemSchema.safeParse(json);
  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const { productId, variantId, quantity } = parsed.data;
  await connectToDatabase();

  // بند ۱-۷ سند Audit: قبل از افزودن، وجود/فعال‌بودن Product و
  // Variant و کافی‌بودن موجودی باید همین‌جا (نه فقط در Recalculate
  // بعدی) بررسی شود تا خطای واضح به کاربر برگردد، نه فقط یک Item
  // «نامعتبر» بی‌صدا در Cart.
  const product = await Product.findOne({
    _id: productId,
    status: "published",
    deletedAt: null,
  }).lean();

  if (!product) {
    return apiError("این محصول در دسترس نیست", { status: 404 });
  }

  const variant = product.variants.find((v) => String(v._id) === variantId);
  if (!variant || !variant.isActive) {
    return apiError("این حالت از محصول در دسترس نیست", { status: 404 });
  }

  const cart = await getOrCreateCart(guard.user.id);

  const existingItem = cart.items.find(
    (item) => String(item.product) === productId && String(item.variantId) === variantId,
  );
  const requestedQuantity = (existingItem?.quantity ?? 0) + quantity;

  // کالایی که برای پرداخت ناتمام خود مشتری کنار است هنوز مال سبد اوست.
  const stock = variant.stock + ((await getOwnHolds(guard.user.id)).stock.get(variantId) ?? 0);
  if (requestedQuantity > stock) {
    return apiError(
      stock === 0
        ? "این کالا موجود نیست"
        : `موجودی کافی نیست (حداکثر ${stock} عدد موجود است)`,
      { status: 409 },
    );
  }

  if (existingItem) {
    existingItem.quantity = requestedQuantity;
  } else {
    // فیلدهای قیمت/در دسترس‌بودن فوراً بعد از این با
    // `recalculateCart` بازنویسی می‌شوند؛ مقادیر این‌جا فقط برای
    // رعایت تایپ ICartItem کامل هستند (Mongoose خودش `_id` را
    // خودکار می‌سازد).
    cart.items.push({
      product: product._id,
      variantId: variant._id,
      quantity,
      unit: variant.unit,
      unitPrice: variant.price,
      discountPercent: variant.discountPercent,
      discountAmount: variant.discountAmount,
      finalUnitPrice: 0,
      itemTotal: 0,
      isAvailable: true,
      unavailableReason: null,
    } as unknown as ICartItem);
  }

  const totals = await recalculateCart(cart);
  await saveCartKeepingSeenPrices(cart, totals.changes);

  if (guard.user.role === ROLES.CUSTOMER) {
    await recordProductStatSafe({ productId, variantId, field: "cartAdds" });
  }

  return apiSuccess(serializeCart(cart, totals), { message: "به سبد خرید اضافه شد" });
}

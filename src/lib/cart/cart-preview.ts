import { recalculateCart, serializeCart } from "@/lib/cart/cart-service";
import { Cart } from "@/models/Cart";

export type CartPreviewItem = {
  id: string;
  title: string | null;
  slug: string | null;
  image: string | null;
  imageBlurDataUrl: string | null;
  unit: string;
  quantity: number;
  itemTotal: number;
  isAvailable: boolean;
  unavailableReason: string | null;
};

export type CartPreview = { items: CartPreviewItem[]; cartTotal: number };

/**
 * نمای کوتاه سبد برای پاپ‌آپ هدر (FIX-049)، جدیدترین کالا اول.
 *
 * عمداً هیچ چیز ذخیره نمی‌شود و سبد تازه هم ساخته نمی‌شود: اگر قیمت تازه این‌جا
 * ذخیره شود، «دیده‌شده» حساب می‌شود و هشدار تغییر قیمت در صفحه سبد گم می‌شود (FIX-044).
 */
export async function getCartPreview(userId: string): Promise<CartPreview> {
  const cart = await Cart.findOne({ user: userId });
  if (!cart || cart.items.length === 0) return { items: [], cartTotal: 0 };

  const { items, cartTotal } = serializeCart(cart, await recalculateCart(cart));
  return {
    items: items
      .map((item) => ({
        id: item.id,
        title: item.product?.title ?? null,
        slug: item.isAvailable ? (item.product?.slug ?? null) : null,
        image: item.product?.image ?? null,
        imageBlurDataUrl: item.product?.imageBlurDataUrl ?? null,
        unit: item.unit,
        quantity: item.quantity,
        itemTotal: item.itemTotal,
        isAvailable: item.isAvailable,
        unavailableReason: item.unavailableReason ?? null,
      }))
      .reverse(),
    cartTotal,
  };
}

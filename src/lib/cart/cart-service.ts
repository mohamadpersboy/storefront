import { isObjectIdOrHexString, type Types } from "mongoose";
import { Cart, type CartDocument } from "@/models/Cart";
import { Product } from "@/models/Product";
import { Coupon } from "@/models/Coupon";
import { CouponRedemption } from "@/models/CouponRedemption";
import { getLiveOffersByVariant, liveOfferKey } from "@/lib/cart/live-offers";
import { getOwnHolds, type OwnHolds } from "@/lib/orders/checkout-order";
import { diffCartLine, type CartItemChange } from "@/lib/cart/cart-changes";
import { recomputeCartItem } from "@/lib/cart/recompute-cart-item";
import { validateCouponEligibility } from "@/lib/discounts/validate-coupon";
import { computeCouponDiscount, computePaymentReward } from "@/lib/discounts/engine";
import { getDiscountSettings } from "@/models/DiscountSettings";
import { getShippingRules } from "@/models/ShippingSettings";
import {
  quoteShipping,
  toItemShippingMethod,
  type ItemShippingMethod,
  type ShippingQuote,
} from "@/lib/shipping/quote";

interface ProductForCart {
  _id: Types.ObjectId;
  title: string;
  slug: string;
  status: string;
  deletedAt: Date | null;
  images: Array<{ url: string; blurDataUrl?: string | null }>;
  shippingMethod?: string | null;
  variants: Array<{
    _id: Types.ObjectId;
    unit: string;
    price: number;
    discountPercent: number;
    discountAmount: number;
    stock: number;
    isActive: boolean;
  }>;
}

function isCartUserDuplicateKeyError(err: unknown): boolean {
  const e = err as {
    code?: number;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
    message?: string;
  } | null;
  if (!e || e.code !== 11000) return false;
  // مسیر اصلی: Mongo ≥ 4.4 همیشه `keyPattern` می‌فرستد.
  if (e.keyPattern) return "user" in e.keyPattern;
  if (e.keyValue) return "user" in e.keyValue;
  // Fallback فقط برای خطای بدون ساختار: نام Index یکتای پیش‌فرض `user_1`.
  return typeof e.message === "string" && /\bindex:\s*user_1\b/.test(e.message);
}

/**
 * یک سبد را برای کاربر پیدا می‌کند، یا اگر نداشت خالی می‌سازد.
 *
 * مسیر سریع: فقط خواندن (هیچ نوشتنی روی سبد موجود نیست، پس
 * `updatedAt` تغییر نمی‌کند). اگر سبدی نبود، Upsert اتمیک با
 * `$setOnInsert` انجام می‌شود تا درخواست‌های هم‌زمان (مثلاً صفحه سبد و
 * API هم‌زمان) هرگز دو سند نسازند. Index یکتای `user` دست‌نخورده
 * می‌ماند؛ اگر Mongo با وجود Upsert هم E11000 روی `user` برگرداند
 * (Race روی Index یکتا)، فقط همان خطا گرفته و سبد برنده دوباره
 * خوانده می‌شود. هر خطای دیگر بدون تغییر پرتاب می‌شود.
 */
export async function getOrCreateCart(userId: string): Promise<CartDocument> {
  // `Types.ObjectId.isValid` هر رشته ۱۲ نویسه‌ای را هم می‌پذیرد؛ این‌جا فقط Hex ۲۴ نویسه معتبر است.
  if (!isObjectIdOrHexString(userId)) {
    throw new Error("شناسه کاربر نامعتبر است");
  }

  const existing = await Cart.findOne({ user: userId });
  if (existing) return existing;

  const now = new Date();
  try {
    return await Cart.findOneAndUpdate(
      { user: userId },
      {
        // `user` از فیلتر Upsert پر می‌شود. زمان‌ها صریح‌اند و
        // `timestamps: false` یعنی `updatedAt` روی سبد موجود هرگز
        // دست نمی‌خورد.
        $setOnInsert: {
          items: [],
          cartTotal: 0,
          appliedCoupon: null,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true, timestamps: false },
    ).orFail();
  } catch (err) {
    if (!isCartUserDuplicateKeyError(err)) throw err;
    const winner = await Cart.findOne({ user: userId });
    if (!winner) throw err;
    return winner;
  }
}

/**
 * وضعیت فعلی کد تخفیف اعمال‌شده روی Cart را (اگر وجود داشته باشد)
 * دوباره اعتبارسنجی می‌کند و مبلغ تخفیف را برمی‌گرداند. از همان توابع
 * خالص Order (بند ۲۷/۴۲ — `validateCouponEligibility` و
 * `computeCouponDiscount`) استفاده می‌کند، نه یک منطق موازی جدید،
 * چون `eligibleAmount` این‌جا (`cart.cartTotal`، یعنی جمع
 * `finalUnitPrice * quantity` بعد از تخفیف Variant) دقیقاً همان
 * `subtotal` است که هنگام ثبت سفارش واقعی محاسبه می‌شود — یعنی همان
 * عددی که کاربر در Cart می‌بیند، در Checkout هم تکرار خواهد شد.
 *
 * اگر کد تخفیف دیگر معتبر نباشد (مثلاً چون Itemها عوض شدند و به
 * حداقل مبلغ نمی‌رسد، یا منقضی/غیرفعال شده)، خودش را از Cart پاک
 * می‌کند — همین‌جا «Discount چند بار روی قیمت اعمال نشود» (بند ۸) هم
 * تضمین می‌شود، چون همیشه حداکثر یک کد فعال روی Cart است.
 */
async function refreshCartCoupon(
  cart: CartDocument,
  holds: OwnHolds,
): Promise<{ amount: number; code: string; discountPercentage: number } | null> {
  if (!cart.appliedCoupon) return null;

  const couponDoc = await Coupon.findById(cart.appliedCoupon.coupon);
  if (!couponDoc) {
    cart.appliedCoupon = null;
    return null;
  }

  const usedByUserCount = await CouponRedemption.countDocuments({
    coupon: couponDoc._id,
    user: cart.user,
  });

  const eligibility = validateCouponEligibility({
    coupon: {
      code: couponDoc.code,
      status: couponDoc.status,
      type: couponDoc.type,
      minOrderAmount: couponDoc.minOrderAmount,
      startsAt: couponDoc.startsAt,
      expiresAt: couponDoc.expiresAt,
      usageLimit: couponDoc.usageLimit,
      usedCount: couponDoc.usedCount - (holds.coupons.get(String(couponDoc._id)) ?? 0),
      perUserLimit: couponDoc.perUserLimit,
      allowedUserIds: couponDoc.allowedUsers.map(String),
    },
    userId: String(cart.user),
    eligibleAmount: cart.cartTotal,
    usedByUserCount,
  });

  if (!eligibility.valid) {
    cart.appliedCoupon = null;
    return null;
  }

  const amount = computeCouponDiscount(
    cart.cartTotal,
    couponDoc.discountPercentage,
    couponDoc.maxDiscountAmount,
  );

  return { amount, code: couponDoc.code, discountPercentage: couponDoc.discountPercentage };
}

export interface CartTotals {
  productMap: Map<string, ProductForCart>;
  discount: { amount: number; code: string; discountPercentage: number } | null;
  /**
   * تخفیف خودکار پرداخت آنلاین؛ فقط وقتی کد تخفیفی اعمال نشده باشد. در
   * سفارش هم همین مبلغ کم می‌شود، پس سبد باید آن را نشان دهد.
   */
  paymentReward: { amount: number; discountPercentage: number } | null;
  /** `null` فقط وقتی هیچ کالای در دسترسی در سبد نیست. */
  shipping: ShippingQuote | null;
  /** تغییرهایی که مشتری هنوز ندیده است. */
  changes: CartItemChange[];
}

/**
 * تمام Itemهای یک Cart را از روی وضعیت *زنده* Product/Variant دوباره
 * محاسبه می‌کند (قیمت، تخفیف، در دسترس بودن) و `cartTotal` را
 * به‌روزرسانی می‌کند. سند را Save نمی‌کند — این کار به عهده صدازننده
 * است تا در همان درخواست بتوان بعد از Add/Update هم صدا زد.
 *
 * فقط یک Query برای همه محصولات داخل Cart می‌زند (نه یکی به ازای هر
 * Item) — بند «از N+1 Query جلوگیری کنند» در سند Audit، دقیقاً همین‌جا.
 *
 * خروجی Map محصولات را هم برمی‌گرداند تا لایه Serialize مجبور به
 * Query دوباره برای گرفتن عنوان/تصویر محصول نباشد.
 *
 * `review` فقط برای وقتی است که خود سبد به مشتری نشان داده می‌شود (صفحه سبد و
 * شروع پرداخت): تعدادِ بیشتر از موجودی، به اندازه موجودی کم می‌شود. جاهای دیگر
 * باید با `saveCartKeepingSeenPrices` ذخیره کنند تا تغییر قیمت دیده‌نشده گم نشود.
 */
export async function recalculateCart(
  cart: CartDocument,
  { review = false }: { review?: boolean } = {},
): Promise<CartTotals> {
  const productIds = [...new Set(cart.items.map((item) => String(item.product)))];

  const products = (await Product.find({ _id: { $in: productIds } })
    .select("title slug status deletedAt images variants shippingMethod")
    .lean()) as unknown as ProductForCart[];

  const productMap = new Map(products.map((p) => [String(p._id), p]));

  // بند ۸ سند Audit (Phase 8): اگر یک شگفت‌انگیز *زنده* روی همان
  // Variant وجود داشته باشد، طبق تصمیم کارفرما «بیشترین تخفیف بین
  // شگفت‌انگیز و تخفیف عادی Variant اعمال شود» — نه هر دو با هم. یک
  // Query برای همه محصولات Cart (نه یکی به ازای هر Item).
  const amazingOfferMap = await getLiveOffersByVariant(productIds);

  const holds = await getOwnHolds(cart.user);

  let cartTotal = 0;
  const itemMethods: ItemShippingMethod[] = [];
  const changes: CartItemChange[] = [];

  for (const item of cart.items) {
    const product = productMap.get(String(item.product));
    const variant = product?.variants.find((v) => String(v._id) === String(item.variantId));
    const productIsAvailable = product ? product.status === "published" && !product.deletedAt : false;
    const amazingOffer = amazingOfferMap.get(liveOfferKey(item.product, item.variantId)) ?? null;

    const stock = variant
      ? variant.stock + (holds.stock.get(String(variant._id)) ?? 0)
      : 0;
    const before = {
      quantity: item.quantity,
      finalUnitPrice: item.finalUnitPrice,
      isAvailable: item.isAvailable,
    };
    if (review && productIsAvailable && variant?.isActive && stock > 0) {
      item.quantity = Math.min(item.quantity, stock);
    }

    const recomputed = recomputeCartItem(
      item.quantity,
      variant
        ? {
            price: variant.price,
            discountPercent: variant.discountPercent,
            discountAmount: variant.discountAmount,
            stock,
            isActive: variant.isActive,
            unit: variant.unit,
          }
        : null,
      productIsAvailable,
      amazingOffer,
    );

    item.unit = recomputed.unit;
    item.unitPrice = recomputed.unitPrice;
    item.discountPercent = recomputed.discountPercent;
    item.discountAmount = recomputed.discountAmount;
    item.finalUnitPrice = recomputed.finalUnitPrice;
    item.itemTotal = recomputed.itemTotal;
    item.isAvailable = recomputed.isAvailable;
    item.unavailableReason = recomputed.unavailableReason;

    const change = diffCartLine(String(item._id), before, {
      quantity: item.quantity,
      finalUnitPrice: recomputed.finalUnitPrice,
      // خارج از مرور سبد، شاید خود مشتری تعداد را بیشتر از موجودی کرده باشد.
      isAvailable: review ? recomputed.isAvailable : before.isAvailable,
    });
    if (change) changes.push(change);

    if (recomputed.isAvailable) {
      cartTotal += recomputed.itemTotal;
      itemMethods.push(toItemShippingMethod(product?.shippingMethod));
    }
  }

  cart.cartTotal = cartTotal;

  // کد تخفیف باید *بعد* از نهایی‌شدن cartTotal دوباره اعتبارسنجی شود
  // (اگر Itemها تغییر کرده باشند، حداقل مبلغ ممکن است دیگر برقرار
  // نباشد).
  const discount = await refreshCartCoupon(cart, holds);

  // سبد فقط پرداخت آنلاین دارد (با یا بدون کیف پول)، پس همان پاداشی
  // محاسبه می‌شود که `createOrder` برای سفارش آنلاین کم می‌کند.
  const reward = discount
    ? null
    : computePaymentReward("online", cartTotal, await getDiscountSettings());
  const paymentReward =
    reward && reward.amount > 0
      ? { amount: reward.amount, discountPercentage: reward.percentage }
      : null;

  const shipping =
    itemMethods.length > 0
      ? quoteShipping({
          itemMethods,
          goodsAmount: Math.max(
            0,
            cartTotal - (discount?.amount ?? 0) - (paymentReward?.amount ?? 0),
          ),
          rules: await getShippingRules(),
        })
      : null;

  return { productMap, discount, paymentReward, shipping, changes };
}

/**
 * سبد را ذخیره می‌کند، ولی قیمت عوض‌شده‌ای را که مشتری هنوز در سبد ندیده «دیده‌شده»
 * حساب نمی‌کند تا صفحه سبد هشدار بدهد. قیمت ذخیره‌شده هرگز مبنای پرداخت نیست.
 */
export async function saveCartKeepingSeenPrices(
  cart: CartDocument,
  changes: CartItemChange[],
): Promise<void> {
  const current = new Map<string, number>();
  for (const { itemId, previousPrice } of changes) {
    const item = cart.items.find((i) => String(i._id) === itemId);
    if (!item || previousPrice === undefined) continue;
    current.set(itemId, item.finalUnitPrice);
    item.finalUnitPrice = previousPrice;
  }
  await cart.save();
  for (const item of cart.items) {
    item.finalUnitPrice = current.get(String(item._id)) ?? item.finalUnitPrice;
  }
}

export interface ApplyCouponResult {
  success: boolean;
  reason?: string;
}

/**
 * اعمال یک کد تخفیف جدید روی Cart. قبل از Persist کردن، همان
 * `validateCouponEligibility` را روی `cart.cartTotal` فعلی اجرا
 * می‌کند — پس صدا زدن این تابع باید همیشه *بعد* از یک `recalculateCart`
 * تازه باشد تا `cartTotal` به‌روز باشد (در Route رعایت شده است).
 */
export async function applyCouponToCart(
  cart: CartDocument,
  code: string,
): Promise<ApplyCouponResult> {
  const couponDoc = await Coupon.findOne({ code: code.trim().toUpperCase() });
  if (!couponDoc) {
    return { success: false, reason: "کد تخفیف یافت نشد" };
  }

  const usedByUserCount = await CouponRedemption.countDocuments({
    coupon: couponDoc._id,
    user: cart.user,
  });

  const eligibility = validateCouponEligibility({
    coupon: {
      code: couponDoc.code,
      status: couponDoc.status,
      type: couponDoc.type,
      minOrderAmount: couponDoc.minOrderAmount,
      startsAt: couponDoc.startsAt,
      expiresAt: couponDoc.expiresAt,
      usageLimit: couponDoc.usageLimit,
      usedCount: couponDoc.usedCount,
      perUserLimit: couponDoc.perUserLimit,
      allowedUserIds: couponDoc.allowedUsers.map(String),
    },
    userId: String(cart.user),
    eligibleAmount: cart.cartTotal,
    usedByUserCount,
  });

  if (!eligibility.valid) {
    return { success: false, reason: eligibility.reason };
  }

  cart.appliedCoupon = { coupon: couponDoc._id, code: couponDoc.code };
  return { success: true };
}

export function serializeCart(
  cart: CartDocument,
  { productMap, discount, paymentReward, shipping, changes }: CartTotals,
) {
  const discountAmount = discount?.amount ?? 0;
  return {
    id: String(cart._id),
    items: cart.items.map((item) => {
      const product = productMap.get(String(item.product));
      return {
        id: String(item._id),
        product: product
          ? {
              id: String(product._id),
              title: product.title,
              slug: product.slug,
              image: product.images[0]?.url ?? null,
              imageBlurDataUrl: product.images[0]?.blurDataUrl ?? null,
            }
          : null,
        variantId: String(item.variantId),
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        discountAmount: item.discountAmount,
        finalUnitPrice: item.finalUnitPrice,
        itemTotal: item.itemTotal,
        isAvailable: item.isAvailable,
        unavailableReason: item.unavailableReason,
      };
    }),
    cartTotal: cart.cartTotal,
    appliedCoupon: discount ? { code: discount.code, discountPercentage: discount.discountPercentage } : null,
    discountAmount,
    paymentReward,
    shipping,
    grandTotal: Math.max(
      0,
      cart.cartTotal - discountAmount - (paymentReward?.amount ?? 0) + (shipping?.cost ?? 0),
    ),
    itemCount: cart.items.reduce((sum, item) => sum + item.quantity, 0),
    updatedAt: cart.updatedAt,
    changes,
  };
}

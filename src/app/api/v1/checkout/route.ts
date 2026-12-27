import { connectToDatabase } from "@/lib/db/connect";
import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { checkoutSchema } from "@/lib/validations/checkout";
import { CART_CHANGED_MESSAGE } from "@/lib/cart/cart-changes";
import { getOrCreateCart, recalculateCart } from "@/lib/cart/cart-service";
import { createOrder, OrderCreationError } from "@/lib/orders/create-order";
import {
  CHECKOUT_HOLD_MS,
  registerPaidCheckout,
  settleCheckoutOrder,
  settleOwnCheckouts,
} from "@/lib/orders/checkout-order";
import { initiateOrderPayment, PaymentInitiationError } from "@/lib/payment/initiate-order-payment";

const PAYMENT_NOT_STARTED_MESSAGE =
  "پرداخت شروع نشد و سفارشی ثبت نشد. سبد خرید شما سر جایش است؛ می‌توانید دوباره امتحان کنید.";

/**
 * سبد مشتری را به صفحه بانک می‌فرستد. سفارش همین‌جا ساخته می‌شود، ولی تا رسیدن
 * پول ثبت‌شده نیست و سبد خالی نمی‌شود (FIX-043، `checkout-order.ts`).
 */
export async function POST(request: Request) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  const json = await request.json().catch(() => null);
  const parsed = checkoutSchema.safeParse(json);
  if (!parsed.success) {
    const errors = parsed.error.flatten().fieldErrors;
    return apiError(errors.paymentMethod?.[0] ?? "اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors,
    });
  }

  const { expectedTotal, expectedShippingMethod } = parsed.data;
  if (expectedTotal === undefined || expectedShippingMethod === undefined) {
    return apiError("صفحه سبد خرید قدیمی است. صفحه را تازه کنید و دوباره ثبت کنید.", {
      status: 409,
    });
  }

  await connectToDatabase();

  // تلاش قبلی همین مشتری نباید کالا یا کد تخفیف را از خودش دریغ کند.
  if ((await settleOwnCheckouts(guard.user.id)).includes("busy")) {
    return apiError("پرداخت قبلی شما در حال بررسی است. چند لحظه بعد دوباره امتحان کنید.", {
      status: 409,
    });
  }

  const cart = await getOrCreateCart(guard.user.id);
  const { discount, changes } = await recalculateCart(cart, { review: true });
  if (changes.length > 0) {
    // عمداً ذخیره نمی‌شود: مشتری باید تغییر را در صفحه سبد ببیند.
    return apiError(CART_CHANGED_MESSAGE, { status: 409 });
  }
  await cart.save();

  if (cart.items.length === 0) {
    return apiError("سبد خرید شما خالی است", { status: 422 });
  }
  const unavailableItem = cart.items.find((item) => !item.isAvailable);
  if (unavailableItem) {
    return apiError(
      "برخی از کالاهای سبد خرید دیگر در دسترس نیستند؛ لطفاً سبد خرید را اصلاح کنید",
      { status: 422 },
    );
  }

  const items = cart.items.map((item) => ({
    productId: String(item.product),
    variantId: String(item.variantId),
    quantity: item.quantity,
  }));

  let orderResult;
  try {
    orderResult = await createOrder({
      customerId: guard.user.id,
      items,
      shippingAddress: parsed.data.shippingAddress,
      expected: { totalAmount: expectedTotal, shippingMethod: expectedShippingMethod },
      paymentMethod: parsed.data.paymentMethod,
      couponCode: discount?.code,
      notes: parsed.data.notes,
      actorId: guard.user.id,
      awaitPaymentUntil: new Date(Date.now() + CHECKOUT_HOLD_MS),
    });
  } catch (error) {
    if (error instanceof OrderCreationError) {
      return apiError(error.message, { status: error.status });
    }
    throw error;
  }

  const { order } = orderResult;

  let payment;
  try {
    payment = await initiateOrderPayment({
      orderId: order.id,
      initiatedByUserId: guard.user.id,
      useWallet: parsed.data.useWallet,
      fromCheckout: true,
    });
  } catch (error) {
    try {
      await settleCheckoutOrder(order.id);
    } catch (releaseError) {
      // مهلت پرداخت که تمام شود، آزادسازی دوباره انجام می‌شود.
      console.error("[checkout] releasing order failed:", order.id, (releaseError as Error)?.name);
    }
    if (error instanceof PaymentInitiationError) {
      return apiError(PAYMENT_NOT_STARTED_MESSAGE, { status: error.status });
    }
    throw error;
  }

  // کل مبلغ از کیف پول پرداخت شد؛ برگشتی از بانک در کار نیست.
  if (payment.paidFromWallet && (await registerPaidCheckout(order.id)) !== "registered") {
    return apiError(PAYMENT_NOT_STARTED_MESSAGE, { status: 409 });
  }

  return apiSuccess(
    {
      order: { id: order.id, orderNumber: order.orderNumber, totalAmount: order.totalAmount },
      payment,
    },
    { status: 201 },
  );
}

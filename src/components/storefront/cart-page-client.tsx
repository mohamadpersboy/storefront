"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MapPin,
  PiggyBank,
  Ticket,
  X,
  CreditCard,
  Wallet as WalletIcon,
  Check,
  Loader2,
  Truck,
  Info,
  AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatNumber, TOMAN_GLYPH, formatTomanGlyph } from "@/lib/utils/format";
import { computeWalletSplitPreview } from "@/lib/cart/wallet-split-preview";
import { CART_CHANGED_MESSAGE, type CartItemChange } from "@/lib/cart/cart-changes";
import { CartItemRow, type CartItemData } from "@/components/storefront/cart-item-row";
import { MobileBottomBar } from "@/components/storefront/mobile-bottom-bar";
import { EmptyState } from "@/components/storefront/empty-state";
import {
  formatShipping,
  MIXED_SHIPPING_NOTICE,
  type ShippingQuote,
} from "@/lib/shipping/quote";
import { formatAddressLine } from "@/lib/utils/address";

type CartState = {
  id: string;
  items: CartItemData[];
  cartTotal: number;
  appliedCoupon: { code: string; discountPercentage: number } | null;
  discountAmount: number;
  paymentReward: { amount: number; discountPercentage: number } | null;
  shipping: ShippingQuote | null;
  grandTotal: number;
  itemCount: number;
  changes: CartItemChange[];
};

type AddressSummary = {
  id: string;
  title: string;
  recipientName: string;
  phoneNumber: string;
  province: string;
  city: string;
  addressLine: string;
  plaque: string;
  floor: string;
  unit: string;
  postalCode: string;
  latitude: number | null;
  longitude: number | null;
} | null;

type CartPageClientProps = {
  initialCart: CartState;
  initialAddress: AddressSummary;
  walletBalance: number;
  /** نتیجه پرداخت ناموفقی که مشتری را از بانک به سبد برگردانده است. */
  paymentReturn: "failed" | "refunded" | null;
};

const PAYMENT_RETURN_NOTICE = {
  failed: "پرداخت ناموفق بود و سفارشی ثبت نشد. می‌توانید دوباره امتحان کنید.",
  refunded:
    "پرداخت شما دیر رسید و کالا دیگر موجود نبود، پس سفارشی ثبت نشد. کل مبلغ به کیف پول شما برگشت.",
} as const;

function CartAlert({
  children,
  tone = "danger",
  className,
}: {
  children: React.ReactNode;
  tone?: "danger" | "warning";
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2 rounded-[var(--radius-md)] border px-3 py-3 text-xs font-bold leading-6",
        tone === "danger"
          ? "border-red-200 bg-red-50 text-danger"
          : "border-amber-200 bg-amber-50 text-amber-900",
        className,
      )}
    >
      <AlertTriangle className="mt-1 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

/** شکل استاندارد پاسخ همه Route های این پروژه (`apiSuccess`/`apiError`). */
type ApiEnvelope<T> = { success: boolean; data?: T; message?: string };

/** هزینه ارسال کل سفارش، توضیح سبد ترکیبی و مبلغ مانده تا ارسال رایگان. */
function CartShippingCard({ shipping }: { shipping: ShippingQuote }) {
  return (
    <div className="rounded-[var(--radius-lg)] border border-black/5 bg-white p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
          <Truck className="size-5 -scale-x-100" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold text-[var(--sf-ink)]">هزینه ارسال</p>
          <p
            className={cn(
              "mt-1 leading-5",
              shipping.method === "free"
                ? "text-sm font-bold text-[var(--color-success)]"
                : "text-[11px] text-[var(--sf-ink)]/60",
            )}
          >
            {formatShipping(shipping.method, shipping.cost, formatTomanGlyph)}
          </p>
        </div>
      </div>
      {shipping.isMixed ? (
        <p
          role="note"
          className="mt-3 flex items-start gap-2 rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium leading-6 text-amber-900"
        >
          <Info className="mt-1 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
          {MIXED_SHIPPING_NOTICE}
        </p>
      ) : null}
      {shipping.remainingToFree !== null ? (
        <p className="mt-3 rounded-[var(--radius-md)] bg-[var(--color-success)]/10 px-3 py-2.5 text-xs font-medium leading-6 text-[var(--color-success)]">
          {formatTomanGlyph(shipping.remainingToFree)} تا ارسال رایگان مانده است.
        </p>
      ) : null}
    </div>
  );
}

async function parseJson<T>(response: Response): Promise<ApiEnvelope<T>> {
  return (await response.json().catch(() => ({ success: false }))) as ApiEnvelope<T>;
}

export function CartPageClient({
  initialCart,
  initialAddress,
  walletBalance,
  paymentReturn,
}: CartPageClientProps) {
  const router = useRouter();

  const [cart, setCartState] = useState(initialCart);
  // تا ترک صفحه می‌ماند، چون سرور هر تغییر را فقط یک بار اعلام می‌کند.
  const [changes, setChanges] = useState(initialCart.changes);

  function setCart(next: CartState) {
    setCartState(next);
    if (next.changes.length > 0) {
      setChanges((prev) => [
        ...prev.filter((old) => next.changes.every((c) => c.itemId !== old.itemId)),
        ...next.changes,
      ]);
    }
  }
  const [itemPending, setItemPending] = useState<Record<string, boolean>>({});

  const [couponInput, setCouponInput] = useState("");
  const [couponPending, setCouponPending] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  const [useWallet, setUseWallet] = useState(false);
  const [checkoutPending, setCheckoutPending] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const paymentNotice = paymentReturn ? PAYMENT_RETURN_NOTICE[paymentReturn] : null;
  // هشدار تا ترک صفحه می‌ماند، ولی با تازه کردن صفحه دوباره نمی‌آید.
  useEffect(() => {
    if (paymentReturn) window.history.replaceState(window.history.state, "", "/cart");
  }, [paymentReturn]);

  const hasUnavailableItem = cart.items.some((item) => !item.isAvailable);
  const splitPreview = computeWalletSplitPreview(walletBalance, cart.grandTotal);

  function handleUnauthorized() {
    router.push("/login?redirect=/cart");
  }

  async function updateItemQuantity(itemId: string, quantity: number) {
    if (quantity < 1) {
      return removeItem(itemId);
    }
    setItemPending((prev) => ({ ...prev, [itemId]: true }));
    try {
      const res = await fetch(`/api/v1/cart/items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity }),
      });
      if (res.status === 401) return handleUnauthorized();
      const body = await parseJson<CartState>(res);
      if (res.ok && body.success && body.data) {
        setCart(body.data);
      }
    } finally {
      setItemPending((prev) => ({ ...prev, [itemId]: false }));
    }
  }

  async function removeItem(itemId: string) {
    setItemPending((prev) => ({ ...prev, [itemId]: true }));
    try {
      const res = await fetch(`/api/v1/cart/items/${itemId}`, { method: "DELETE" });
      if (res.status === 401) return handleUnauthorized();
      const body = await parseJson<CartState>(res);
      if (res.ok && body.success && body.data) {
        setCart(body.data);
      }
    } finally {
      setItemPending((prev) => ({ ...prev, [itemId]: false }));
    }
  }

  async function applyCoupon() {
    if (!couponInput.trim()) return;
    setCouponPending(true);
    setCouponError(null);
    try {
      const res = await fetch("/api/v1/cart/coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: couponInput.trim() }),
      });
      if (res.status === 401) return handleUnauthorized();
      const body = await parseJson<CartState>(res);
      if (!res.ok || !body.success || !body.data) {
        setCouponError(body.message ?? "این کد تخفیف قابل استفاده نیست");
        return;
      }
      setCart(body.data);
      setCouponInput("");
    } finally {
      setCouponPending(false);
    }
  }

  async function removeCoupon() {
    setCouponPending(true);
    setCouponError(null);
    try {
      const res = await fetch("/api/v1/cart/coupon", { method: "DELETE" });
      if (res.status === 401) return handleUnauthorized();
      const body = await parseJson<CartState>(res);
      if (res.ok && body.success && body.data) {
        setCart(body.data);
      }
    } finally {
      setCouponPending(false);
    }
  }

  // آدرس‌های ثبت‌شده پیش از الزامی شدن پلاک؛ سرور هم آن‌ها را رد می‌کند.
  const missingPlaque = Boolean(initialAddress && !initialAddress.plaque.trim());

  /** سبد را با قیمت و روش ارسال همین لحظه از سرور می‌گیرد. */
  async function refreshCart() {
    const res = await fetch("/api/v1/cart").catch(() => null);
    if (!res?.ok) return;
    const body = await parseJson<CartState>(res);
    if (body.success && body.data) setCart(body.data);
  }

  async function handleCheckout() {
    if (!initialAddress) {
      setCheckoutError("لطفاً یک آدرس تحویل انتخاب کنید");
      return;
    }
    if (missingPlaque) {
      setCheckoutError("پلاک آدرس تحویل ثبت نشده است؛ لطفاً آدرس را ویرایش کنید");
      return;
    }
    if (hasUnavailableItem) {
      setCheckoutError("برخی از کالاهای سبد خرید در دسترس نیستند؛ لطفاً ابتدا آن‌ها را حذف کنید");
      return;
    }

    setCheckoutPending(true);
    setCheckoutError(null);
    try {
      const res = await fetch("/api/v1/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shippingAddress: {
            recipientName: initialAddress.recipientName,
            phoneNumber: initialAddress.phoneNumber,
            province: initialAddress.province,
            city: initialAddress.city,
            addressLine: initialAddress.addressLine,
            plaque: initialAddress.plaque,
            floor: initialAddress.floor,
            unit: initialAddress.unit,
            postalCode: initialAddress.postalCode,
            ...(initialAddress.latitude !== null ? { latitude: initialAddress.latitude } : {}),
            ...(initialAddress.longitude !== null ? { longitude: initialAddress.longitude } : {}),
          },
          paymentMethod: "online",
          useWallet,
          // همان چیزی که مشتری روی صفحه می‌بیند؛ سرور فقط مقایسه می‌کند.
          expectedTotal: cart.grandTotal,
          expectedShippingMethod: cart.shipping?.method,
        }),
      });

      if (res.status === 401) return handleUnauthorized();

      type CheckoutData = {
        order: { id: string; orderNumber: string; totalAmount: number };
        payment: { paymentUrl: string | null; paidFromWallet: boolean };
      };
      const body = await parseJson<CheckoutData>(res);

      if (!res.ok || !body.success || !body.data) {
        // سفارشی ثبت نشده است؛ سبد با وضعیت همین لحظه تازه شود.
        await refreshCart();
        setCheckoutError(body.message ?? "ثبت سفارش ممکن نشد");
        return;
      }

      const { order, payment } = body.data;

      if (payment.paymentUrl) {
        window.location.href = payment.paymentUrl;
        return;
      }

      router.push(
        `/payment/result?status=success&orderNumber=${encodeURIComponent(order.orderNumber)}&amount=${order.totalAmount}`,
      );
    } finally {
      setCheckoutPending(false);
    }
  }

  if (cart.items.length === 0) {
    // سبد خالی نوار «ثبت نهایی سفارش» ندارد، پس نوار پایین سراسری همین‌جا نشان داده می‌شود.
    return (
      <>
        <div className="pb-[76px] tab:pb-0">
          {paymentNotice ? <CartAlert className="mx-4 mt-4 tab:mx-6">{paymentNotice}</CartAlert> : null}
          <EmptyState
            illustration="cart"
            title="سبد خرید شما خالی است"
            description="قالی موردعلاقه‌تان را به سبد اضافه کنید."
            actionLabel="مشاهده محصولات"
            actionHref="/"
          />
        </div>
        <MobileBottomBar />
      </>
    );
  }

  return (
    <div className="pb-[calc(env(safe-area-inset-bottom)+96px)]">
      <div className="space-y-4 px-4 py-4 tab:px-6">
        {paymentNotice ? <CartAlert>{paymentNotice}</CartAlert> : null}
        {changes.length > 0 ? <CartAlert tone="warning">{CART_CHANGED_MESSAGE}</CartAlert> : null}
        {/* آدرس تحویل */}
        <div className="rounded-[var(--radius-lg)] border border-black/5 bg-white p-4">
          {initialAddress ? (
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                <MapPin className="size-5" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[var(--sf-ink)]">آدرس تحویل — {initialAddress.title}</p>
                  <Link href="/account/addresses" className="shrink-0 text-[11px] font-bold text-[var(--color-primary)]">
                    تغییر
                  </Link>
                </div>
                <p className="mt-1 text-[11px] leading-5 text-[var(--sf-ink)]/50">
                  {initialAddress.province}، {initialAddress.city}، {formatAddressLine(initialAddress)}
                </p>
                {missingPlaque && (
                  <Link
                    href={`/account/addresses/${initialAddress.id}/edit`}
                    className="mt-1.5 block text-[11px] font-bold leading-5 text-danger"
                  >
                    پلاک این آدرس ثبت نشده است. برای ادامه خرید، آن را وارد کنید.
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <Link
              href="/account/addresses/new"
              className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] border border-dashed border-black/15 py-3 text-xs font-bold text-[var(--color-primary)]"
            >
              <MapPin className="size-4" strokeWidth={1.75} aria-hidden="true" />
              افزودن آدرس تحویل
            </Link>
          )}
        </div>

        {/* اقلام سبد خرید */}
        <div className="space-y-3">
          {cart.items.map((item) => (
            <CartItemRow
              key={item.id}
              item={item}
              change={changes.find((c) => c.itemId === item.id)}
              pending={Boolean(itemPending[item.id])}
              onQuantityChange={updateItemQuantity}
              onRemove={removeItem}
            />
          ))}
        </div>

        {/* هزینه ارسال */}
        {cart.shipping ? <CartShippingCard shipping={cart.shipping} /> : null}

        {/* کد تخفیف */}
        <div className="rounded-[var(--radius-lg)] border border-black/5 bg-white p-4">
          <div className="mb-3 flex items-center gap-2">
            <Ticket className="size-4 text-[var(--sf-ink)]/40" strokeWidth={1.75} aria-hidden="true" />
            <p className="text-xs font-bold text-[var(--sf-ink)]">کد تخفیف</p>
          </div>

          {cart.appliedCoupon ? (
            <div className="flex items-center justify-between rounded-[var(--radius-md)] bg-[var(--color-success)]/10 px-3 py-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[var(--color-success)]">
                <Check className="size-4" strokeWidth={2} aria-hidden="true" />
                {cart.appliedCoupon.code}
              </div>
              <button
                type="button"
                onClick={removeCoupon}
                disabled={couponPending}
                aria-label="حذف کد تخفیف"
                className="text-[var(--sf-ink)]/40 disabled:opacity-50"
              >
                <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="مثلاً WELCOME20"
                dir="ltr"
                className="flex-1 rounded-[var(--radius-md)] border border-black/10 bg-gray-50 px-3 py-2.5 text-left text-xs text-[var(--sf-ink)] placeholder:text-gray-400 focus:border-[var(--color-primary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={applyCoupon}
                disabled={couponPending || !couponInput.trim()}
                className="shrink-0 rounded-[var(--radius-md)] bg-[var(--sf-ink)] px-4 text-xs font-bold text-white disabled:opacity-40"
              >
                اعمال
              </button>
            </div>
          )}
          {cart.appliedCoupon && cart.discountAmount > 0 ? (
            <p className="mt-2.5 flex items-center gap-1.5 text-xs text-[var(--sf-ink)]/70">
              <PiggyBank className="size-4 shrink-0 text-[var(--color-success)]" strokeWidth={1.75} aria-hidden="true" />
              <span>
                با این کد{" "}
                <strong className="font-bold text-[var(--color-success)]">
                  {formatNumber(cart.discountAmount)} {TOMAN_GLYPH}
                </strong>{" "}
                از مبلغ فاکتور کم شد
              </span>
            </p>
          ) : null}
          {couponError ? <p className="mt-2 text-[11px] font-medium text-danger">{couponError}</p> : null}
        </div>

        {/* روش پرداخت */}
        <div className="rounded-[var(--radius-lg)] border border-black/5 bg-white p-4">
          <p className="mb-3 text-xs font-bold text-[var(--sf-ink)]">روش پرداخت</p>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setUseWallet(false)}
              className={cn(
                "flex w-full items-center gap-3 rounded-[var(--radius-md)] border p-3 text-right",
                !useWallet ? "border-[var(--color-primary)] bg-[var(--color-primary-soft)]/40" : "border-black/10",
              )}
            >
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                  !useWallet ? "border-[var(--color-primary)] bg-[var(--color-primary)]" : "border-gray-300",
                )}
              >
                {!useWallet && <Check className="size-3 text-white" strokeWidth={3} aria-hidden="true" />}
              </span>
              <CreditCard className="size-5 text-[var(--sf-ink)]/60" strokeWidth={1.75} aria-hidden="true" />
              <span className="flex-1">
                <span className="block text-xs font-bold text-[var(--sf-ink)]">پرداخت آنلاین</span>
                <span className="block text-[11px] text-[var(--sf-ink)]/50">پرداخت کامل مبلغ از طریق درگاه بانکی</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => setUseWallet(true)}
              disabled={walletBalance <= 0}
              className={cn(
                "flex w-full items-center gap-3 rounded-[var(--radius-md)] border p-3 text-right disabled:opacity-50",
                useWallet ? "border-[var(--color-primary)] bg-[var(--color-primary-soft)]/40" : "border-black/10",
              )}
            >
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                  useWallet ? "border-[var(--color-primary)] bg-[var(--color-primary)]" : "border-gray-300",
                )}
              >
                {useWallet && <Check className="size-3 text-white" strokeWidth={3} aria-hidden="true" />}
              </span>
              <WalletIcon className="size-5 text-[var(--sf-ink)]/60" strokeWidth={1.75} aria-hidden="true" />
              <span className="flex-1">
                <span className="block text-xs font-bold text-[var(--sf-ink)]">پرداخت ترکیبی (کیف پول + آنلاین)</span>
                <span className="block text-[11px] text-[var(--sf-ink)]/50">
                  {walletBalance > 0
                    ? `موجودی کیف پول: ${formatNumber(walletBalance)} ${TOMAN_GLYPH}`
                    : "موجودی کیف پول شما صفر است"}
                </span>
              </span>
            </button>
          </div>
        </div>

        {/* جزئیات فاکتور */}
        <div className="rounded-[var(--radius-lg)] border border-black/5 bg-white p-4">
          <p className="mb-3 text-xs font-bold text-[var(--sf-ink)]">جزئیات فاکتور</p>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between text-[var(--sf-ink)]/60">
              <span>جمع سبد خرید</span>
              <span className="text-[var(--sf-ink)]">
                {formatNumber(cart.cartTotal)} {TOMAN_GLYPH}
              </span>
            </div>
            {cart.discountAmount > 0 && (
              <div className="flex items-center justify-between text-[var(--color-success)]">
                <span>تخفیف</span>
                <span>−{formatNumber(cart.discountAmount)} {TOMAN_GLYPH}</span>
              </div>
            )}
            {cart.paymentReward && cart.paymentReward.amount > 0 ? (
              <div className="flex items-center justify-between text-[var(--color-success)]">
                <span>پاداش پرداخت آنلاین</span>
                <span>−{formatNumber(cart.paymentReward.amount)} {TOMAN_GLYPH}</span>
              </div>
            ) : null}
            {cart.shipping ? (
              <div className="flex items-center justify-between gap-3 text-[var(--sf-ink)]/60">
                <span className="shrink-0">هزینه ارسال</span>
                <span
                  className={cn(
                    "text-left",
                    cart.shipping.method === "free"
                      ? "font-bold text-[var(--color-success)]"
                      : "text-[var(--sf-ink)]",
                  )}
                >
                  {formatShipping(cart.shipping.method, cart.shipping.cost, formatTomanGlyph)}
                </span>
              </div>
            ) : null}
            {useWallet && splitPreview.walletPortion > 0 && (
              <div className="flex items-center justify-between text-[var(--color-success)]">
                <span>پرداخت از کیف پول</span>
                <span>−{formatNumber(splitPreview.walletPortion)} {TOMAN_GLYPH}</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-dashed border-black/10 pt-2 text-sm font-bold text-[var(--sf-ink)]">
              <span>{useWallet ? "مبلغ قابل پرداخت به درگاه" : "جمع نهایی سفارش"}</span>
              <span>
                {formatNumber(useWallet ? splitPreview.gatewayPortion : cart.grandTotal)} {TOMAN_GLYPH}
              </span>
            </div>
          </div>
        </div>

        {checkoutError ? (
          <p className="rounded-[var(--radius-md)] bg-red-50 px-3 py-2.5 text-xs font-medium text-danger">
            {checkoutError}
          </p>
        ) : null}
      </div>

      {/* نوار پایین چسبان — ثبت نهایی سفارش (هم‌الگو با ProductAddToCartBar) */}
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-40",
          "border-t border-black/5 bg-white/95 backdrop-blur-xl",
          "px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3",
        )}
      >
        <button
          type="button"
          onClick={handleCheckout}
          disabled={checkoutPending || hasUnavailableItem || !initialAddress || missingPlaque}
          className={cn(
            "flex h-12 w-full items-center justify-between rounded-2xl px-5 text-sm font-bold text-white transition-colors",
            checkoutPending || hasUnavailableItem || !initialAddress || missingPlaque
              ? "cursor-not-allowed bg-gray-300"
              : "bg-[var(--color-primary)] active:bg-[var(--color-primary-hover)]",
          )}
        >
          <span className="flex items-center gap-2">
            {checkoutPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            ثبت نهایی سفارش
          </span>
          <span>
            {formatNumber(useWallet ? splitPreview.gatewayPortion : cart.grandTotal)}{" "}
            <span className="text-[10px] font-medium">{TOMAN_GLYPH}</span>
          </span>
        </button>
      </div>
    </div>
  );
}

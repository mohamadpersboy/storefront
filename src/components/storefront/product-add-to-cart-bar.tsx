"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatNumber, TOMAN_GLYPH } from "@/lib/utils/format";
import { notifyCartChanged } from "@/components/storefront/cart-indicator";
import { StockAlertButton } from "@/components/storefront/stock-alert-button";
import { computeSelectionTotal } from "@/lib/storefront/product-purchase-math";

type ProductAddToCartBarProps = {
  productId: string;
  variantId: string;
  quantity: number;
  finalUnitPrice: number;
  isOutOfStock: boolean;
  /**
   * فقط بعد از پاسخ موفق واقعی API صدا زده می‌شود (نه Optimistic) —
   * `ProductPurchasePanel` این مقادیر را برای ردیف
   * `ProductCartAdditionsSummary` نگه می‌دارد. `variantId`/`quantity`/
   * `finalUnitPrice` مقادیر لحظهٔ کلیک هستند (از طریق Closure خودِ
   * `handleAddToCart`)، نه هر مقدار جدیدی که بعداً کاربر انتخاب کند.
   * `itemId` همان شناسه واقعی Item در سبد سرور است (از پاسخ خودِ
   * API استخراج می‌شود، نه ساخته‌شده اینجا) — برای دکمه حذف هر ردیف
   * لازم است.
   */
  onAdded?: (variantId: string, quantity: number, finalUnitPrice: number, itemId: string) => void;
  isAuthenticated: boolean;
  stockAlertActive: boolean;
  onStockAlertChange: (variantId: string, subscribed: boolean) => void;
};

type AddToCartResponseBody = {
  message?: string;
  data?: { items?: { id: string; variantId: string }[] };
};

const SUCCESS_FEEDBACK_MS = 1500;

/**
 * نوار پایین چسبان مخصوص صفحه محصول («مبلغ قابل پرداخت» + دکمه
 * افزودن به سبد) — جایگزین `MobileBottomBar` سراسری روی همین صفحه
 * (نگاه کنید `StorefrontChrome`)، هم‌الگو با رفرنس کارفرما.
 *
 * به `POST /api/v1/cart/items` واقعی وصل است (همان مدل/Route Cart
 * که از قبل کامل ساخته شده — نه Mock). خطای برگشتی از خودِ API
 * (مثلاً «موجودی کافی نیست…») مستقیم به کاربر نشان داده می‌شود، نه
 * یک پیام عمومی. کاربر مهمان (۴۰۱) به `/login` هدایت می‌شود.
 * اندازه ناموجود به‌جای خرید، دکمه «موجود شد خبرم کن» دارد.
 */
export function ProductAddToCartBar({
  productId,
  variantId,
  quantity,
  finalUnitPrice,
  isOutOfStock,
  onAdded,
  isAuthenticated,
  stockAlertActive,
  onStockAlertChange,
}: ProductAddToCartBarProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const total = computeSelectionTotal(finalUnitPrice, quantity);

  async function handleAddToCart() {
    if (pending || isOutOfStock) return;
    setPending(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/v1/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, variantId, quantity }),
      });

      if (response.status === 401) {
        router.push("/login");
        return;
      }

      const body = (await response.json().catch(() => null)) as AddToCartResponseBody | null;

      if (!response.ok) {
        setErrorMessage(body?.message ?? "افزودن به سبد خرید انجام نشد");
        return;
      }

      setSuccess(true);
      notifyCartChanged();
      // شناسه واقعی همان Item را از پاسخ خودِ سبد پیدا کن (نه حدس
      // بزن) — اگر به هر دلیلی در پاسخ نبود (نباید پیش بیاید)، این
      // افزودن فقط در `ProductCartAdditionsSummary` نمایش داده
      // نمی‌شود؛ خودِ افزودن به سبد سرور هرحال موفق بوده.
      const matchedItem = body?.data?.items?.find((item) => item.variantId === variantId);
      if (matchedItem) {
        onAdded?.(variantId, quantity, finalUnitPrice, matchedItem.id);
      }
      setTimeout(() => setSuccess(false), SUCCESS_FEEDBACK_MS);
    } catch {
      setErrorMessage("خطا در برقراری ارتباط — دوباره تلاش کنید");
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className={cn(
        "fixed inset-x-0 bottom-0 z-40",
        "border-t border-black/5 bg-white/95 backdrop-blur-xl",
        "px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3",
      )}
    >
      {errorMessage && <p className="mb-2 text-xs font-medium text-[var(--sf-cherry)]">{errorMessage}</p>}

      <div className="flex items-center justify-between gap-3">
        {isOutOfStock ? (
          <>
            <p className="text-sm font-bold text-gray-500">ناموجود</p>
            <StockAlertButton
              productId={productId}
              variantId={variantId}
              isAuthenticated={isAuthenticated}
              subscribed={stockAlertActive}
              onChange={onStockAlertChange}
              onError={setErrorMessage}
            />
          </>
        ) : (
          <>
            <div>
              <p className="text-[11px] text-gray-500">مبلغ قابل پرداخت</p>
              <p className="text-sm font-bold text-[var(--sf-ink)]">
                {formatNumber(total)} <span className="text-[10px] font-medium">{TOMAN_GLYPH}</span>
              </p>
            </div>

            <button
              type="button"
              onClick={handleAddToCart}
              disabled={pending}
              className={cn(
                "flex h-12 flex-1 max-w-[220px] items-center justify-center gap-2 rounded-2xl text-sm font-bold text-white transition-colors",
                success
                  ? "bg-[var(--color-success)]"
                  : "bg-[var(--color-primary)] active:bg-[var(--color-primary-hover)]",
                pending && "opacity-70",
              )}
            >
              {success ? (
                <>
                  <Check className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
                  افزوده شد
                </>
              ) : (
                <>
                  <ShoppingBag className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
                  افزودن به سبد خرید
                </>
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { formatNumber, TOMAN_GLYPH, toPersianDigits } from "@/lib/utils/format";
import { computeDisplayDiscountPercent } from "@/lib/utils/pricing";
import { clampQuantity, mergeCartAddition, type CartAddition } from "@/lib/storefront/product-purchase-math";
import { sendProductActivity, setSelectedVariant } from "@/lib/storefront/product-activity";
import type { ProductDetailVariant } from "@/lib/storefront/get-product-detail";
import { ProductVariantSelector } from "@/components/storefront/product-variant-selector";
import { ProductVariantDetails } from "@/components/storefront/product-variant-details";
import { ProductQuantityStepper } from "@/components/storefront/product-quantity-stepper";
import { ProductAddToCartBar } from "@/components/storefront/product-add-to-cart-bar";
import { ProductPriceTrendCard } from "@/components/storefront/product-price-trend-card";
import type { PriceChartData } from "@/lib/price-history/view";
import { ProductCartAdditionsSummary } from "@/components/storefront/product-cart-additions-summary";

type ProductPurchasePanelProps = {
  productId: string;
  variants: ProductDetailVariant[];
  defaultVariantId: string | null;
  /**
   * ردیف‌های واقعی سبد خرید کاربر برای همین محصول، از
   * `getCartAdditionsForProduct` در خودِ `page.tsx` (Server
   * Component) — نه یک آرایه خالی همیشگی. این‌جوری با هر Refresh
   * از بین نمی‌رود، چون از سبد واقعی سرور می‌آید، نه یک State محلی
   * که با هر Reload صفر می‌شود.
   */
  initialCartAdditions: CartAddition[];
  /** نمودار قیمت هر اندازه با کلید شناسه Variant؛ نبودن کلید = خطای خواندن. */
  priceCharts: Record<string, PriceChartData | null>;
  isAuthenticated: boolean;
  /** شناسه اندازه‌هایی که کاربر برایشان «موجود شد خبرم کن» زده است. */
  initialStockAlerts: string[];
};

/**
 * پنل خرید صفحه محصول — قیمت + انتخاب Variant + ریز مشخصات +
 * Stepper تعداد + نوار پایین چسبان افزودن به سبد. یک Client
 * Component واحد چون این بخش‌ها State مشترک دارند (Variant
 * انتخاب‌شده و تعداد).
 *
 * **اصلاح‌شده طبق بازخورد کارفرما (نسخه قبلی رنگ/ویژگی‌ها را داخل
 * خودِ Pill می‌گذاشت):** برچسب هر Pill حالا دقیقاً `unit` خودِ
 * Variant است (نگاه کنید `ProductVariantSelector`)، نه ترکیبی از
 * رنگ+ویژگی. رنگ و ویژگی‌های فنی Variant *انتخاب‌شده* در یک خط
 * جدا (`ProductVariantDetails`) زیر Pillها نشان داده می‌شوند.
 *
 * **اصلاح دوم طبق بازخورد کارفرما:** بخش قیمت دیگر کارت
 * (بک‌گراند/سایه) نیست — بدون بک‌گراند، همه اطلاعاتش وسط‌چین. ردیف
 * وضعیت موجودی («موجود در انبار»/نقطه سبز) کامل حذف شد؛ خودِ منطق
 * `isOutOfStock` (غیرفعال‌کردن Stepper/دکمه افزودن به سبد) دست‌نخورده
 * ماند — فقط آن سطر *نمایشی* حذف شد.
 *
 * تغییر Variant، تعداد را به ۱ برمی‌گرداند — موجودی Variant قبلی
 * ربطی به Variant تازه ندارد، پس ادامه‌دادن با همان عدد قبلی
 * می‌توانست بیشتر از موجودی جدید باشد.
 *
 * فاصله رزروشده برای نوار پایین چسبان دیگر اینجا نیست — به آخر
 * `page.tsx` منتقل شد (باگ رفع‌شده: قبلاً بین Stepper تعداد و کارت
 * توضیحات یک فاصله بزرگ بی‌معنی ایجاد می‌کرد، چون این پنل همیشه
 * قبل از توضیحات رندر می‌شد، نه لزوماً آخرین بخش صفحه).
 *
 * **افزوده‌شده طبق دستور صریح بعدی کارفرما:** `ProductCartAdditionsSummary`
 * بین Stepper تعداد و کارت توضیحات محصول — فهرست Variantهایی که
 * کاربر از همین صفحه با موفقیت به سبد اضافه کرده (تعداد + جمع
 * قیمت هر Variant، هرکدام با دکمه حذف مستقیماً از سبد سرور)، جمع
 * کل هم داخل خودِ دکمه «پرداخت» است (نگاه کنید مستندات خودِ
 * `ProductCartAdditionsSummary`). `additions` یک State محلی همین
 * Component است (نه Fetch از سبد واقعی سرور)؛ فقط بعد از پاسخ
 * *موفق* `ProductAddToCartBar` به‌روز می‌شود (`handleAdded` →
 * `mergeCartAddition`، با `itemId` واقعی از پاسخ API)، و فقط بعد
 * از پاسخ *موفق* حذف واقعی هم یک ردیف پاک می‌شود (`handleRemoved`)
 * — پس هیچ‌وقت وضعیتی را نشان نمی‌دهد که واقعاً روی سرور همین‌طور
 * نباشد.
 *
 * **اصلاح‌شده طبق دستور صریح بعدی کارفرما (این بخش نباید با هر
 * Refresh از بین برود):** مقدار اولیه این State دیگر آرایه خالی
 * نیست — از Prop `initialCartAdditions` (خودِ سبد واقعی سرور،
 * خوانده‌شده در `page.tsx`) می‌آید؛ یعنی اگر کاربر قبلاً از همین
 * محصول چیزی به سبد اضافه کرده باشد، همان لحظه بارگذاری اول صفحه
 * (نه فقط بعد از یک Add تازه در همین بازدید) هم دیده می‌شود.
 *
 * عمداً بدون بخش «خاستگاه» (رفرنس دارد ولی محصول فرش معادلی ندارد)
 * و بدون توضیحات/ویژگی‌های فنی *عمومی محصول* (طبق دستور صریح
 * کارفرما: فعلاً طراحی نشود تا دستور بعدی) — این با ویژگی‌های فنی
 * *مختص هر Variant* در `ProductVariantDetails` فرق دارد که همان
 * دستور فعلی صریحاً خواسته.
 */
export function ProductPurchasePanel({
  productId,
  variants,
  defaultVariantId,
  initialCartAdditions,
  priceCharts,
  isAuthenticated,
  initialStockAlerts,
}: ProductPurchasePanelProps) {
  const [selectedVariantId, setSelectedVariantId] = useState(
    defaultVariantId ?? variants[0]?.id ?? "",
  );
  const [quantity, setQuantity] = useState(1);
  // مقدار اولیه از سبد *واقعی* سرور می‌آید (نگاه کنید مستندات بالا
  // و `getCartAdditionsForProduct`) — از اینجا به بعد فقط با
  // Add/Remove‌های همین بازدید به‌روز می‌شود (بدون Poll/Refetch).
  // این‌جاست، نه داخل کارت، تا با عوض کردن اندازه باز یا بسته بماند.
  const [priceChartOpen, setPriceChartOpen] = useState(false);
  const [additions, setAdditions] = useState<CartAddition[]>(initialCartAdditions);
  const [stockAlerts, setStockAlerts] = useState(initialStockAlerts);

  const selectedVariant = variants.find((v) => v.id === selectedVariantId) ?? variants[0] ?? null;
  const activeVariantId = selectedVariant?.id;

  // دکمه علاقه‌مندی در نوار بالاست و باید بداند کدام اندازه دیده می‌شود.
  useEffect(() => {
    if (activeVariantId) setSelectedVariant(productId, activeVariantId);
  }, [productId, activeVariantId]);

  function handleAdded(variantId: string, addedQuantity: number, finalUnitPrice: number, itemId: string) {
    const variant = variants.find((v) => v.id === variantId);
    if (!variant) return;
    setAdditions((current) =>
      mergeCartAddition(current, {
        variantId,
        itemId,
        unitLabel: variant.unit,
        quantity: addedQuantity,
        unitPrice: finalUnitPrice,
        isAvailable: true,
      }),
    );
  }

  // بعد از حذف *موفق* واقعی از سبد سرور (خودِ `DELETE` داخل
  // `ProductCartAdditionsSummary` انجام می‌شود) — اینجا فقط همان
  // ردیف از فهرست محلی این صفحه هم پاک می‌شود.
  function handleRemoved(variantId: string) {
    setAdditions((current) => current.filter((a) => a.variantId !== variantId));
  }

  // بعد از کم شدن *موفق* تعداد (`PATCH`) — ردیف با مقدار تازه سرور
  // جایگزین می‌شود.
  function handleUpdated(variantId: string, patch: Partial<CartAddition>) {
    setAdditions((current) => current.map((a) => (a.variantId === variantId ? { ...a, ...patch } : a)));
  }

  function handleStockAlertChange(variantId: string, subscribed: boolean) {
    setStockAlerts((current) =>
      subscribed ? [...current, variantId] : current.filter((id) => id !== variantId),
    );
  }

  function handleSelectVariant(variantId: string) {
    setSelectedVariantId(variantId);
    setQuantity(1);
    void sendProductActivity("select", productId, variantId);
  }

  function handleQuantityChange(nextQuantity: number) {
    if (!selectedVariant) return;
    setQuantity(clampQuantity(nextQuantity, selectedVariant.stock));
  }

  if (!selectedVariant) return null;

  const hasRealDiscount = selectedVariant.finalPrice < selectedVariant.price;
  const discountPercent = hasRealDiscount
    ? computeDisplayDiscountPercent(selectedVariant.price, selectedVariant.finalPrice)
    : 0;
  const savingsAmount = selectedVariant.price - selectedVariant.finalPrice;
  const isOutOfStock = selectedVariant.stock === 0 || !selectedVariant.isActive;

  return (
    <>
      <section className="flex flex-col gap-3 px-4 pt-3 tab:mx-auto tab:max-w-md tab:px-6">
        {/* قیمت — بدون بک‌گراند، وسط‌چین (طبق دستور صریح کارفرما) */}
        <div className="flex flex-col items-center gap-2 py-1 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2">
            {hasRealDiscount && (
              <span className="shrink-0 rounded-md bg-[var(--sf-cherry)] px-1.5 py-0.5 text-[11px] font-bold text-white">
                ٪{toPersianDigits(discountPercent)}
              </span>
            )}
            <p className="text-2xl font-extrabold text-[var(--sf-ink)]">
              {formatNumber(selectedVariant.finalPrice)}{" "}
              <span className="text-xs font-medium text-gray-400">{TOMAN_GLYPH}</span>
            </p>
          </div>

          {hasRealDiscount && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-xs text-gray-400 line-through">
                {formatNumber(selectedVariant.price)}
              </span>
              <span className="rounded-full bg-[var(--sf-cherry-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--sf-cherry)]">
                {formatNumber(savingsAmount)} {TOMAN_GLYPH} صرفه‌جویی
              </span>
            </div>
          )}
        </div>

        <ProductVariantSelector
          variants={variants}
          selectedVariantId={selectedVariant.id}
          onSelect={handleSelectVariant}
        />

        <ProductVariantDetails
          colorName={selectedVariant.colorName}
          colorHex={selectedVariant.colorHex}
          attributes={selectedVariant.attributes}
        />

        {!isOutOfStock && (
          <ProductQuantityStepper
            quantity={quantity}
            stock={selectedVariant.stock}
            finalUnitPrice={selectedVariant.finalPrice}
            onChange={handleQuantityChange}
          />
        )}
      </section>

      <ProductCartAdditionsSummary additions={additions} onRemoved={handleRemoved} onUpdated={handleUpdated} />

      <ProductPriceTrendCard
        key={selectedVariant.id}
        unit={selectedVariant.unit}
        data={priceCharts[selectedVariant.id] ?? null}
        open={priceChartOpen}
        onToggle={() => setPriceChartOpen((value) => !value)}
      />

      <ProductAddToCartBar
        key={`bar-${selectedVariant.id}`}
        productId={productId}
        variantId={selectedVariant.id}
        quantity={quantity}
        finalUnitPrice={selectedVariant.finalPrice}
        isOutOfStock={isOutOfStock}
        onAdded={handleAdded}
        isAuthenticated={isAuthenticated}
        stockAlertActive={stockAlerts.includes(selectedVariant.id)}
        onStockAlertChange={handleStockAlertChange}
      />
    </>
  );
}

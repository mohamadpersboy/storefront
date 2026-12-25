import { Check } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatNumber, TOMAN_GLYPH } from "@/lib/utils/format";
import type { ProductDetailVariant } from "@/lib/storefront/get-product-detail";

type ProductVariantSelectorProps = {
  variants: ProductDetailVariant[];
  selectedVariantId: string;
  onSelect: (variantId: string) => void;
};

/**
 * انتخاب Variant — به‌صورت Pill تخت، برچسبش دقیقاً خودِ `unit`
 * همان Variant است (چیزی که هنگام ثبت محصول در Dashboard وارد شده،
 * مثلاً «۱۲ متری»/«۶ متری») — نه ترکیبی از رنگ/ویژگی‌ها (طبق
 * اصلاح صریح کارفرما، چون آن ترکیب گمراه‌کننده بود). رنگ و
 * ویژگی‌های فنی Variant انتخاب‌شده جای دیگری، در یک خط جدا زیر
 * همین Pillها، نشان داده می‌شوند (نگاه کنید `ProductVariantDetails`
 * در `ProductPurchasePanel`). Variant غیرفعال یا ناموجود کم‌رنگ
 * است و برچسب «ناموجود» دارد، ولی انتخاب می‌شود تا مشتری بتواند «موجود شد
 * خبرم کن» را برای همان اندازه بزند (FIX-023).
 *
 * **اصلاح‌شده طبق بازخورد کارفرما:** حتی وقتی محصول فقط یک Variant
 * دارد، این بخش کامل حذف نمی‌شود — چون همان یک Pill تنها جایی است
 * که واحد فروش (`unit`) محصول نمایش داده می‌شود؛ حذف کل بخش یعنی
 * آن اطلاعات هیچ‌جا دیده نشود.
 */
export function ProductVariantSelector({
  variants,
  selectedVariantId,
  onSelect,
}: ProductVariantSelectorProps) {
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-[var(--sf-ink)]">انتخاب واحد فروش</p>
      <div className="flex flex-wrap gap-2">
        {variants.map((variant) => {
          const isSelected = variant.id === selectedVariantId;
          const isUnavailable = !variant.isActive || variant.stock === 0;

          return (
            <button
              key={variant.id}
              type="button"
              onClick={() => onSelect(variant.id)}
              aria-pressed={isSelected}
              className={cn(
                "relative min-w-[92px] rounded-2xl px-4 py-2.5 text-start transition-colors",
                isUnavailable
                  ? cn(
                      "border bg-gray-50 text-gray-400",
                      isSelected ? "border-[var(--color-primary)]" : "border-gray-200",
                    )
                  : isSelected
                    ? "bg-[var(--color-primary)] text-white shadow-sm"
                    : "border border-gray-200 bg-white text-[var(--sf-ink)] active:bg-gray-50",
              )}
            >
              {isSelected && (
                <span className="absolute -top-1.5 -end-1.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-[var(--color-primary)]">
                  <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} aria-hidden="true" />
                </span>
              )}
              <span className="block text-xs font-bold">{variant.unit}</span>
              <span className={cn("mt-0.5 block text-[11px]", isUnavailable ? "text-gray-400" : isSelected ? "text-white/90" : "text-gray-500")}>
                {isUnavailable ? "ناموجود" : `${formatNumber(variant.finalPrice)} ${TOMAN_GLYPH}`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

import type { ProductCardData } from "@/components/storefront/product-card";
import { cn } from "@/lib/utils/cn";

/**
 * برچسب بالای کارت محصول. اگر محصول هم «پیشنهاد فروشنده» و هم «شگفت‌انگیز» باشد،
 * برچسب و قیمت شگفت‌انگیز را می‌گیرد (تصمیم مالک، FIX-051).
 */
export function getOfferLabel(
  item: Pick<ProductCardData, "isSellerPick" | "amazingOffer">,
): { text: string; color: string } | null {
  if (item.amazingOffer) return { text: "پیشنهاد شگفت‌انگیز", color: "text-[var(--sf-cherry)]" };
  if (item.isSellerPick) return { text: "پیشنهاد فروشنده", color: "text-[var(--color-primary)]" };
  return null;
}

/** برچسب کارت‌های ردیفی و شبکه‌ای. بدون برچسب هم جا می‌گیرد تا کارت‌ها هم‌تراز بمانند. */
export function ProductOfferLabel({ item }: { item: ProductCardData }) {
  const label = getOfferLabel(item);
  return (
    <p
      aria-hidden={!label}
      className={cn("mb-2 text-center text-[11px] font-bold", label ? label.color : "invisible")}
    >
      {label?.text ?? "پیشنهاد"}
    </p>
  );
}

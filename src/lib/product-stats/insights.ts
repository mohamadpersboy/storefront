import type { ProductStatRow, StatCounts } from "@/lib/product-stats/types";

export const INSIGHT_LIMIT = 5;
/** کمتر از این، بازدید برای نتیجه گرفتن کم است. */
export const MIN_VIEWS_FOR_LOW_SALES = 10;
/** خرید حداکثر دو درصد بازدید = «کم خریده شده». */
export const LOW_SALES_RATIO = 0.02;
export const MIN_INTEREST = 3;
export const MIN_VIEWS_OUT_OF_STOCK = 10;

export interface LowSalesInsight {
  productId: string;
  title: string;
  views: number;
  purchases: number;
}

export interface OutOfStockInsight {
  /** شناسه محصول، یا محصول و اندازه؛ برای کلید فهرست. */
  id: string;
  productId: string;
  title: string;
  /** `null` یعنی همه اندازه‌های محصول ناموجود است. */
  sizeLabel: string | null;
  favorites: number;
  cartAdds: number;
  views: number;
}

const wants = (c: Pick<StatCounts, "favorites" | "cartAdds">) => c.favorites + c.cartAdds;

/** «زیاد دیده شده ولی کم خریده شده»: موجود، پربازدیدتر از میانگین، کم‌فروش. */
export function findLowSales(products: ProductStatRow[]): LowSalesInsight[] {
  const viewed = products.filter((p) => p.views > 0);
  const average = viewed.reduce((sum, p) => sum + p.views, 0) / Math.max(viewed.length, 1);
  const minViews = Math.max(MIN_VIEWS_FOR_LOW_SALES, average);

  return viewed
    .filter((p) => p.status === "published" && p.stock > 0 && p.views >= minViews)
    .filter((p) => p.purchases <= p.views * LOW_SALES_RATIO)
    .sort((a, b) => b.views - a.views)
    .slice(0, INSIGHT_LIMIT)
    .map((p) => ({ productId: p.id, title: p.title, views: p.views, purchases: p.purchases }));
}

/** «پرطرفدار ولی ناموجود»: کل محصول یا یک اندازه آن که موجودی ندارد. */
export function findWantedOutOfStock(products: ProductStatRow[]): OutOfStockInsight[] {
  const found: OutOfStockInsight[] = [];
  for (const p of products) {
    if (p.status !== "published") continue;
    const base = { productId: p.id, title: p.title };

    if (p.stock === 0) {
      if (wants(p) >= MIN_INTEREST || p.views >= MIN_VIEWS_OUT_OF_STOCK) {
        found.push({ ...base, id: p.id, sizeLabel: null, favorites: p.favorites, cartAdds: p.cartAdds, views: p.views });
      }
      continue;
    }
    for (const size of p.sizes) {
      if (!size.isActive || size.stock !== 0 || wants(size) + size.views < MIN_INTEREST) continue;
      found.push({
        ...base,
        id: `${p.id}:${size.id}`,
        sizeLabel: size.label,
        favorites: size.favorites,
        cartAdds: size.cartAdds,
        views: size.views,
      });
    }
  }
  return found.sort((a, b) => wants(b) - wants(a) || b.views - a.views).slice(0, INSIGHT_LIMIT);
}

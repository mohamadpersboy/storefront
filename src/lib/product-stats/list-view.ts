import type { ProductStatRow } from "@/lib/product-stats/types";

export type StatSort = "views" | "favorites" | "cartAdds" | "purchases" | "stock";

export const STAT_SORT_OPTIONS: Array<{ value: StatSort; label: string }> = [
  { value: "views", label: "بیشترین بازدید" },
  { value: "favorites", label: "بیشترین علاقه‌مندی" },
  { value: "cartAdds", label: "بیشترین افزودن به سبد" },
  { value: "purchases", label: "بیشترین خرید" },
  { value: "stock", label: "کمترین موجودی" },
];

/** حروف عربی و نیم‌فاصله در جستجو تفاوتی ایجاد نمی‌کند. */
const normalize = (value: string) =>
  value.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\s\u200c]+/g, " ").trim().toLowerCase();

const activity = (p: ProductStatRow) => p.views + p.favorites + p.cartAdds + p.purchases;

export function filterAndSortProducts(products: ProductStatRow[], search: string, sort: StatSort): ProductStatRow[] {
  const query = normalize(search);
  return products
    .filter((p) => normalize(p.title).includes(query))
    .sort((a, b) => {
      const primary = sort === "stock" ? a.stock - b.stock : b[sort] - a[sort];
      return primary || activity(b) - activity(a) || a.title.localeCompare(b.title, "fa");
    });
}

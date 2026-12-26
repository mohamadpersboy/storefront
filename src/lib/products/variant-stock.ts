export interface StockConflict {
  id: string;
  unit: string;
  /** موجودی فعلی انبار. */
  stock: number;
}

/**
 * فرم محصول ممکن است ساعت‌ها باز بماند و در این فاصله فروش یا لغو سفارش
 * موجودی را عوض کند. `initialStock` موجودیِ لحظه باز شدن فرم است:
 *
 * - مدیر عدد را عوض نکرده: موجودی فعلی انبار می‌ماند.
 * - مدیر عوض کرده و انبار تکان نخورده: عدد مدیر.
 * - هر دو عوض شده‌اند: تعارض؛ حدس نمی‌زنیم و مدیر باید عدد تازه را ببیند.
 *
 * اندازه تازه یا درخواست بدون `initialStock` همان `stock` ارسالی را می‌گیرد.
 */
export function resolveVariantStock<
  T extends { id?: string; unit: string; stock: number; initialStock?: number },
>(
  incoming: T[],
  current: Array<{ _id?: unknown; stock?: number }>,
): { variants: Array<Omit<T, "initialStock">>; conflicts: StockConflict[] } {
  const liveStock = new Map(current.map((v) => [String(v._id), v.stock ?? 0]));
  const conflicts: StockConflict[] = [];

  const variants = incoming.map(({ initialStock, ...variant }) => {
    const live = variant.id === undefined ? undefined : liveStock.get(variant.id);
    if (initialStock === undefined || live === undefined) return variant;
    if (variant.stock === initialStock) return { ...variant, stock: live };
    if (live !== initialStock && live !== variant.stock) {
      conflicts.push({ id: variant.id!, unit: variant.unit, stock: live });
    }
    return variant;
  });

  return { variants, conflicts };
}

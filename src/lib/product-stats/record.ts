import type { Types } from "mongoose";
import { tehranDayKey } from "@/lib/dashboard/tehran-period";
import { ProductDailyStat } from "@/models/ProductDailyStat";

export type ProductStatField = "views" | "favorites" | "cartAdds";

type RecordInput = {
  productId: Types.ObjectId | string;
  /** `null` یعنی خود محصول، بدون اندازه. */
  variantId: Types.ObjectId | string | null;
  field: ProductStatField;
  now?: Date;
};

/** یکی به شمارش امروز اضافه می‌کند. خطا را بالا می‌برد. */
export async function recordProductStat({ productId, variantId, field, now = new Date() }: RecordInput): Promise<void> {
  // تا ساخته شدن Index یکتا صبر می‌کند؛ وگرنه دو ردیف برای یک روز ممکن بود.
  await ProductDailyStat.init();

  const increment = () =>
    ProductDailyStat.updateOne(
      { product: productId, variant: variantId, day: tehranDayKey(now) },
      { $inc: { [field]: 1 }, $setOnInsert: { createdAt: now } },
      { upsert: true, timestamps: false, setDefaultsOnInsert: false },
    );

  try {
    await increment();
  } catch (error) {
    // اولین بازدید هم‌زمان دو نفر: یکی ردیف را ساخته است، دومی فقط اضافه می‌کند.
    if ((error as { code?: number }).code !== 11000) throw error;
    await increment();
  }
}

/** آمار هرگز نباید خرید یا دیدن سایت را خراب کند. */
export async function recordProductStatSafe(input: RecordInput): Promise<void> {
  try {
    await recordProductStat(input);
  } catch (error) {
    console.error("[product-stats] record failed:", error);
  }
}

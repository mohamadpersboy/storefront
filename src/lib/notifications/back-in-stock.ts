import type { Types } from "mongoose";
import { Color } from "@/models/Color";
import { Favorite } from "@/models/Favorite";
import { Product } from "@/models/Product";
import { StockAlert } from "@/models/StockAlert";
import { notifyBackInStock } from "./events";

interface StockVariant {
  _id: unknown;
  stock?: number;
  isActive?: boolean;
}

interface StockProduct {
  status?: string;
  deletedAt?: Date | null;
  variants: StockVariant[];
}

interface AnnounceOptions {
  now?: Date;
  alertsOnly?: boolean;
}

/** هر اندازه محصول و این‌که مشتری همین حالا می‌تواند آن را بخرد یا نه. */
export type VariantAvailability = Map<string, boolean>;

export function variantAvailability(product: StockProduct): VariantAvailability {
  const onSale = product.status === "published" && !product.deletedAt;
  return new Map(
    product.variants.map((v) => [
      String(v._id),
      onSale && (v.isActive ?? true) && (v.stock ?? 0) > 0,
    ]),
  );
}

/**
 * اندازه‌هایی که قبلاً وجود داشتند، قابل خرید نبودند و حالا هستند. اندازهٔ
 * تازه «دوباره» موجود نشده، پس حساب نمی‌شود.
 */
export function restockedVariantIds(
  before: VariantAvailability,
  after: VariantAvailability,
): string[] {
  return [...after].filter(([id, available]) => available && before.get(id) === false).map(([id]) => id);
}

/**
 * به علاقه‌مندان محصول (همه اندازه‌ها) و کسانی که «خبرم کن» زده‌اند (فقط همان
 * اندازه) خبر می‌دهد؛ هر کاربر یک اعلان. درخواست جواب‌داده‌شده حذف می‌شود. بعد از ذخیرهٔ موفق صدا
 * زده می‌شود و Best-effort است: شکست آن ذخیرهٔ محصول یا لغو سفارش را خراب نمی‌کند.
 * با `alertsOnly` فقط کسانی که «خبرم کن» زده‌اند خبر می‌گیرند.
 */
export async function announceBackInStock(
  productId: Types.ObjectId,
  before: VariantAvailability,
  { now = new Date(), alertsOnly = false }: AnnounceOptions = {},
): Promise<void> {
  try {
    if (![...before.values()].includes(false)) return;
    const product = await Product.findById(productId)
      .select("title slug status deletedAt variants")
      .lean();
    if (!product) return;

    const restocked = new Set(restockedVariantIds(before, variantAvailability(product)));
    if (restocked.size === 0) return;

    const [favoriteUsers, alerts] = await Promise.all([
      alertsOnly ? [] : Favorite.distinct("user", { product: productId }),
      StockAlert.find({ product: productId, variantId: { $in: [...restocked] } }).lean(),
    ]);
    if (favoriteUsers.length + alerts.length === 0) return;

    const variants = product.variants.filter((v) => restocked.has(String(v._id)));
    const colors = await Color.find({ _id: { $in: variants.flatMap((v) => v.colorId ?? []) } })
      .select("name")
      .lean();
    const colorNames = new Map(colors.map((c) => [String(c._id), c.name]));

    const sizes = variants.map((v) => ({
      id: String(v._id),
      label: [v.unit, colorNames.get(String(v.colorId))].filter(Boolean).join(" "),
    }));

    const favorites = new Set(favoriteUsers.map(String));
    const alertsByUser = Map.groupBy(alerts, (alert) => String(alert.user));
    const recipients = [...new Set([...favorites, ...alertsByUser.keys()])].map((userId) => {
      const own = alertsByUser.get(userId) ?? [];
      const requested = new Set(own.map((alert) => String(alert.variantId)));
      return {
        userId,
        sizes: favorites.has(userId) ? sizes : sizes.filter((size) => requested.has(size.id)),
        alertIds: own.map((alert) => String(alert._id)),
      };
    });

    await notifyBackInStock(
      { productId, slug: product.slug, title: product.title },
      recipients,
      now,
    );
    await StockAlert.deleteMany({ _id: { $in: alerts.map((alert) => alert._id) } });
  } catch (error) {
    console.error("[notifications] back-in-stock announcement failed:", error);
  }
}

/** بعد از لغو یا مرجوعی: موجودی همین حالا به انبار برگشته و ثبت شده است. */
export async function announceReturnedStock(
  items: Array<{ product: Types.ObjectId; variantId: unknown; quantity: number }>,
  options: AnnounceOptions = {},
): Promise<void> {
  try {
    const returned = new Map<string, number>();
    for (const item of items) {
      const id = String(item.variantId);
      returned.set(id, (returned.get(id) ?? 0) + item.quantity);
    }
    const products = await Product.find({ _id: { $in: items.map((i) => i.product) } })
      .select("status deletedAt variants")
      .lean();
    for (const product of products) {
      const before = variantAvailability({
        ...product,
        variants: product.variants.map((v) => ({
          ...v,
          stock: (v.stock ?? 0) - (returned.get(String(v._id)) ?? 0),
        })),
      });
      await announceBackInStock(product._id, before, options);
    }
  } catch (error) {
    console.error("[notifications] returned stock announcement failed:", error);
  }
}

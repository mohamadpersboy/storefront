import type { Types } from "mongoose";
import { ROLES } from "@/lib/constants/rbac";
import { getTehranDayRange } from "@/lib/dashboard/tehran-period";
import { connectToDatabase } from "@/lib/db/connect";
import type {
  ProductStatRow,
  ProductStatsReport,
  SizeStatRow,
  StatCounts,
  StatRange,
} from "@/lib/product-stats/types";
import { Color } from "@/models/Color";
import { Favorite } from "@/models/Favorite";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { Product, type IProduct } from "@/models/Product";
import { ProductDailyStat } from "@/models/ProductDailyStat";
import { User } from "@/models/User";

type Attribute = { name: string; value: string };

interface PurchaseLine {
  product: Types.ObjectId;
  variantId: Types.ObjectId | null;
  title: string;
  unit: string;
  colorName: string | null;
  attributes?: Attribute[];
  quantity: number;
}

interface DailyTotals {
  _id: { product: Types.ObjectId; variant: Types.ObjectId | null };
  views: number;
  favorites: number;
  cartAdds: number;
}

type LeanProduct = Pick<IProduct, "title" | "slug" | "images" | "status" | "variants" | "deletedAt" | "sortOrder"> & {
  _id: Types.ObjectId;
};

export const UNKNOWN_SIZE_ID = "unknown";

const zero = (): StatCounts => ({ views: 0, favorites: 0, cartAdds: 0, purchases: 0 });

/**
 * خرید = سفارشی که پولش رسیده و لغو یا مرجوع نشده (همان قانون صفحه اول پنل).
 * هر سفارش فقط یک بار و در روز اولین پرداختش حساب می‌شود، حتی با چند پرداخت.
 */
function getPurchaseLines(from: Date, to: Date): Promise<PurchaseLine[]> {
  return Payment.aggregate<PurchaseLine>([
    { $match: { status: "paid" } },
    { $group: { _id: "$order", paidAt: { $min: { $ifNull: ["$paidAt", "$createdAt"] } } } },
    { $match: { paidAt: { $gte: from, $lte: to } } },
    { $lookup: { from: Order.collection.name, localField: "_id", foreignField: "_id", as: "order" } },
    { $unwind: "$order" },
    { $match: { "order.status": { $nin: ["cancelled", "returned"] } } },
    { $unwind: "$order.items" },
    { $replaceRoot: { newRoot: "$order.items" } },
    { $project: { _id: 0, product: 1, variantId: 1, title: 1, unit: 1, colorName: 1, attributes: 1, quantity: 1 } },
  ]);
}

function getDailyTotals(fromKey: string, toKey: string): Promise<DailyTotals[]> {
  return ProductDailyStat.aggregate<DailyTotals>([
    { $match: { day: { $gte: fromKey, $lte: toKey } } },
    {
      $group: {
        _id: { product: "$product", variant: "$variant" },
        views: { $sum: "$views" },
        favorites: { $sum: "$favorites" },
        cartAdds: { $sum: "$cartAdds" },
      },
    },
  ]);
}

/** علاقه‌مندی‌های قبل از شروع ثبت آمار: فقط آن‌ها که هنوز در حساب مشتری هست و بدون اندازه. */
function getEarlierFavorites(from: Date, before: Date): Promise<Array<{ _id: Types.ObjectId; count: number }>> {
  return Favorite.aggregate([
    { $match: { createdAt: { $gte: from, $lt: before } } },
    { $lookup: { from: User.collection.name, localField: "user", foreignField: "_id", as: "user" } },
    { $match: { "user.role": ROLES.CUSTOMER } },
    { $group: { _id: "$product", count: { $sum: 1 } } },
  ]);
}

const signature = (unit: string, colorName: string | null, attributes: Attribute[] = []) =>
  JSON.stringify([unit, colorName, attributes.map((a) => `${a.name}=${a.value}`).sort()]);

/**
 * سفارش‌های قبل از FIX-019 شناسه اندازه‌ای را دارند که دیگر نیست. آن‌ها با
 * مشخصات ثبت‌شده در سفارش پیدا می‌شوند، فقط اگر دقیقاً یک اندازه همان باشد.
 */
function findSizeId(product: LeanProduct, colorNames: Map<string, string>, line: PurchaseLine): string {
  const id = String(line.variantId);
  if (product.variants.some((v) => String(v._id) === id)) return id;
  const wanted = signature(line.unit, line.colorName, line.attributes);
  const same = product.variants.filter(
    (v) => signature(v.unit, colorNames.get(String(v.colorId)) ?? null, v.attributes) === wanted,
  );
  return same.length === 1 ? String(same[0]!._id) : UNKNOWN_SIZE_ID;
}

export async function getProductStatsReport(range: StatRange, now: Date = new Date()): Promise<ProductStatsReport> {
  await connectToDatabase();
  const { from, fromKey, toKey } = getTehranDayRange(now, range);
  const firstStat = await ProductDailyStat.findOne().sort({ createdAt: 1 }).select("createdAt").lean();
  const recordedSince = firstStat?.createdAt ?? null;

  const [daily, purchases, earlierFavorites] = await Promise.all([
    getDailyTotals(fromKey, toKey),
    getPurchaseLines(from, now),
    getEarlierFavorites(from, recordedSince && recordedSince < now ? recordedSince : now),
  ]);

  const activeIds = [
    ...daily.map((d) => d._id.product),
    ...purchases.map((p) => p.product),
    ...earlierFavorites.map((f) => f._id),
  ];
  // Aggregate عمداً است: `find` محصول حذف‌شده‌ای را که فروش داشته پنهان می‌کند.
  const products = await Product.aggregate<LeanProduct>([
    { $match: { $or: [{ status: "published", deletedAt: null }, { _id: { $in: activeIds } }] } },
    { $project: { title: 1, slug: 1, images: 1, status: 1, variants: 1, deletedAt: 1, sortOrder: 1 } },
  ]);
  const colorIds = products.flatMap((p) => (p.variants ?? []).flatMap((v) => (v.colorId ? [v.colorId] : [])));
  const colors = await Color.find({ _id: { $in: colorIds } }).select("name hexCode").lean();
  const colorById = new Map(colors.map((c) => [String(c._id), { name: c.name, hexCode: c.hexCode }]));
  const colorNames = new Map(colors.map((c) => [String(c._id), c.name]));

  const productCounts = new Map<string, StatCounts>();
  const sizeCounts = new Map<string, StatCounts>();
  const countsOf = (map: Map<string, StatCounts>, key: string) => {
    const counts = map.get(key) ?? zero();
    map.set(key, counts);
    return counts;
  };

  const productById = new Map(products.map((p) => [String(p._id), { ...p, variants: p.variants ?? [] }]));

  for (const row of daily) {
    const id = String(row._id.product);
    const product = productById.get(id);
    if (!product) continue;
    const total = countsOf(productCounts, id);
    total.favorites += row.favorites;
    total.cartAdds += row.cartAdds;
    if (!row._id.variant) {
      total.views += row.views;
      continue;
    }
    const variantId = String(row._id.variant);
    const known = product.variants.some((v) => String(v._id) === variantId);
    const size = countsOf(sizeCounts, `${id}:${known ? variantId : UNKNOWN_SIZE_ID}`);
    size.views += row.views;
    size.favorites += row.favorites;
    size.cartAdds += row.cartAdds;
  }

  for (const row of earlierFavorites) countsOf(productCounts, String(row._id)).favorites += row.count;

  for (const line of purchases) {
    const id = String(line.product);
    const product = productById.get(id);
    if (!product) continue;
    countsOf(productCounts, id).purchases += line.quantity;
    countsOf(sizeCounts, `${id}:${findSizeId(product, colorNames, line)}`).purchases += line.quantity;
  }

  const rows = [...productById.values()].map((p): ProductStatRow => {
    const id = String(p._id);
    const sizes = p.variants.map((v): SizeStatRow => ({
      ...(sizeCounts.get(`${id}:${v._id}`) ?? zero()),
      id: String(v._id),
      label: v.unit,
      details: (v.attributes ?? []).map((a) => `${a.name}: ${a.value}`).join("، ") || null,
      color: colorById.get(String(v.colorId)) ?? null,
      stock: v.stock ?? 0,
      isActive: v.isActive ?? true,
    }));
    const unknown = sizeCounts.get(`${id}:${UNKNOWN_SIZE_ID}`);
    if (unknown) {
      sizes.push({ ...unknown, id: UNKNOWN_SIZE_ID, label: "اندازه حذف‌شده یا نامشخص", details: null, color: null, stock: null, isActive: false });
    }
    return {
      ...(productCounts.get(id) ?? zero()),
      id,
      title: p.title,
      slug: p.slug ?? null,
      imageUrl: p.images?.[0]?.url ?? null,
      status: p.deletedAt ? "deleted" : p.status,
      stock: p.variants.reduce((sum, v) => sum + ((v.isActive ?? true) ? (v.stock ?? 0) : 0), 0),
      sizes,
    };
  });

  return { range, from, recordedSince, products: rows };
}

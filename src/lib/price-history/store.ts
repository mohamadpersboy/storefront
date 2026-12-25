import type { Types } from "mongoose";

import { AmazingOffer } from "@/models/AmazingOffer";
import { PriceHistory, type IPriceHistory, type IPricePoint } from "@/models/PriceHistory";
import { Product, type IProductVariant } from "@/models/Product";
import { extendPoints, type OfferWindow } from "./derive";

type Id = Types.ObjectId | string;

interface Snapshot {
  published: boolean;
  variants: IProductVariant[];
  histories: Map<string, IPriceHistory>;
  offersOf: (variantId: Id) => OfferWindow[];
}

async function readSnapshot(productId: Id): Promise<Snapshot | null> {
  const [product, histories] = await Promise.all([
    Product.findById(productId).select("status variants").lean(),
    PriceHistory.find({ product: productId }).lean<IPriceHistory[]>(),
  ]);
  if (!product) return null;

  const oldest = histories.reduce((min, h) => Math.min(min, h.syncedAt.getTime()), Date.now());
  const offers = await AmazingOffer.find({ productId, endAt: { $gte: new Date(oldest - 1) } })
    .select("variantId discountType discountValue startAt endAt isActive")
    .lean();

  return {
    published: product.status === "published",
    variants: product.variants ?? [],
    histories: new Map(histories.map((h) => [String(h._id), h])),
    offersOf: (variantId) => offers.filter((o) => String(o.variantId) === String(variantId)),
  };
}

/** اولین نقطه هر اندازه = قیمت واقعی همان لحظه. اجرای دوباره چیزی را عوض نمی‌کند. */
async function startMissing(productId: Id, snapshot: Snapshot, now: Date): Promise<void> {
  if (!snapshot.published) return;
  const missing = snapshot.variants.filter((v) => !snapshot.histories.has(String(v._id)));
  await Promise.all(
    missing.map((variant) =>
      PriceHistory.updateOne(
        { _id: variant._id },
        {
          $setOnInsert: {
            product: productId,
            points: extendPoints([], variant, snapshot.offersOf(variant._id), now, now),
            syncedAt: now,
          },
        },
        { upsert: true },
      ),
    ),
  );
}

/**
 * باید **قبل از** هر نوشتنی صدا زده شود که قیمت را عوض می‌کند (محصول یا
 * شگفت‌انگیز). گذشته را تا این لحظه با قیمت‌های فعلی قطعی می‌کند؛ تغییر تازه
 * از همین لحظه به بعد خودبه‌خود حساب می‌شود و ثبت جدا لازم ندارد.
 */
export async function closePriceHistory(productId: Id): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot(productId);
    if (!snapshot) return;
    const now = new Date();
    await startMissing(productId, snapshot, now);

    const results = await Promise.all(
      snapshot.variants.map(async (variant) => {
        const history = snapshot.histories.get(String(variant._id));
        if (!history || history.syncedAt >= now) return true;
        const points = extendPoints(
          history.points,
          variant,
          snapshot.offersOf(variant._id),
          history.syncedAt,
          now,
        );
        // شرط `syncedAt`: دو ذخیره هم‌زمان نقطه‌های هم را پاک نکنند.
        const { matchedCount } = await PriceHistory.updateOne(
          { _id: variant._id, syncedAt: history.syncedAt },
          { $set: { points, syncedAt: now } },
        );
        return matchedCount === 1;
      }),
    );
    if (results.every(Boolean)) return;
  }
  throw new Error("price history is busy");
}

/**
 * تاریخچه قیمت هر اندازه تا `now`. اندازه‌ای که هنوز تاریخچه ندارد از همین
 * لحظه شروع می‌شود (تصمیم مالک: نمودار از قیمت امروز شروع شود).
 */
export async function readPriceHistory(productId: Id): Promise<Map<string, IPricePoint[]>> {
  const snapshot = await readSnapshot(productId);
  if (!snapshot) return new Map();
  const now = new Date();
  await startMissing(productId, snapshot, now);

  return new Map(
    snapshot.variants.map((variant) => {
      const history = snapshot.histories.get(String(variant._id));
      return [
        String(variant._id),
        extendPoints(
          history?.points ?? [],
          variant,
          snapshot.offersOf(variant._id),
          history?.syncedAt ?? now,
          now,
        ),
      ];
    }),
  );
}

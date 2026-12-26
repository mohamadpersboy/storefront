import type { Types } from "mongoose";
import { Product, type ProductStatus } from "@/models/Product";
import { SellerPick } from "@/models/SellerPick";
import {
  buildColorsMap,
  isDisplayable,
  PRODUCT_CARD_FIELDS,
  toDisplayableCards,
  type LeanProductForCard,
} from "@/lib/storefront/homepage-products";
import type { ProductCardData } from "@/components/storefront/product-card";

const PICK_ORDER = { sortOrder: 1, createdAt: -1, _id: -1 } as const;

type PickedProduct = LeanProductForCard & { status: ProductStatus };

/** محصول‌های انتخاب‌شده به ترتیب مدیر. محصول حذف‌شده در نتیجه نیست. */
async function getPickedProducts(): Promise<PickedProduct[]> {
  const picks = await SellerPick.find().sort(PICK_ORDER).select("product").lean();
  if (picks.length === 0) return [];

  const products = (await Product.find({ _id: { $in: picks.map((pick) => pick.product) } })
    .select(`${PRODUCT_CARD_FIELDS} status`)
    .lean()) as unknown as PickedProduct[];
  const byId = new Map(products.map((product) => [String(product._id), product]));

  return picks.flatMap((pick) => byId.get(String(pick.product)) ?? []);
}

export type SellerPickRow = {
  productId: string;
  title: string;
  imageUrl: string | null;
  /** چرا در سایت دیده نمی‌شود؛ `null` یعنی دیده می‌شود. */
  hiddenReason: "unpublished" | "no_image" | null;
};

export async function listSellerPicks(): Promise<SellerPickRow[]> {
  return (await getPickedProducts()).map((product) => ({
    productId: String(product._id),
    title: product.title,
    imageUrl: product.images[0]?.url ?? null,
    hiddenReason:
      product.status !== "published" ? "unpublished" : isDisplayable(product) ? null : "no_image",
  }));
}

/** محصول تازه اول فهرست می‌آید. اگر از قبل باشد، جایش عوض نمی‌شود. */
export async function addSellerPick(productId: Types.ObjectId | string): Promise<"added" | "exists"> {
  const first = await SellerPick.findOne().sort(PICK_ORDER).select("sortOrder").lean();
  try {
    const result = await SellerPick.updateOne(
      { product: productId },
      { $setOnInsert: { sortOrder: (first?.sortOrder ?? 1) - 1 } },
      { upsert: true },
    );
    return result.upsertedCount === 1 ? "added" : "exists";
  } catch (error) {
    // دو درخواست هم‌زمان برای یک محصول: دومی به کلید یکتا می‌خورد.
    if ((error as { code?: number }).code === 11000) return "exists";
    throw error;
  }
}

export async function removeSellerPick(productId: string): Promise<boolean> {
  return (await SellerPick.deleteOne({ product: productId })).deletedCount === 1;
}

/** محصولی که در این فاصله از فهرست حذف شده، دوباره ساخته نمی‌شود. */
export async function reorderSellerPicks(productIds: string[]): Promise<void> {
  await SellerPick.bulkWrite(
    productIds.map((product, sortOrder) => ({
      updateOne: { filter: { product }, update: { $set: { sortOrder } } },
    })),
  );
}

export type SellerPickPage = { items: ProductCardData[]; page: number; totalPages: number };

/** کارت‌های قابل نمایش در فروشگاه؛ هم کروسل صفحه اصلی و هم صفحه کامل. */
export async function getSellerPickCards(page: number, limit: number): Promise<SellerPickPage> {
  const visible = (await getPickedProducts()).filter(
    (product) => product.status === "published" && isDisplayable(product),
  );
  const pageProducts = visible.slice((page - 1) * limit, page * limit);

  return {
    items: await toDisplayableCards(pageProducts, await buildColorsMap(pageProducts)),
    page,
    totalPages: Math.max(1, Math.ceil(visible.length / limit)),
  };
}

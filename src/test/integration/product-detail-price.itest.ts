import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";

import { recalculateCart } from "@/lib/cart/cart-service";
import { connectToDatabase } from "@/lib/db/connect";
import { getProductDetailBySlug } from "@/lib/storefront/get-product-detail";
import { AmazingOffer } from "@/models/AmazingOffer";
import { Cart } from "@/models/Cart";
import { Product } from "@/models/Product";

const user = new mongoose.Types.ObjectId();
const products: mongoose.Types.ObjectId[] = [];
const HOUR = 3_600_000;
let seq = 0;

async function seed(offer: { on: 0 | 1; percent: number; from?: number; to?: number }, stock = 5) {
  const slug = `itest-detail-price-${Date.now()}-${seq++}`;
  const product = await Product.create({
    title: "فرش تست",
    slug,
    category: new mongoose.Types.ObjectId(),
    status: "published",
    variants: [
      { unit: "۶ متری", price: 1000, discountPercent: 10, stock: 5, isActive: true },
      { unit: "۱۲ متری", price: 2000, stock, isActive: true },
    ],
  });
  products.push(product._id);
  await AmazingOffer.create({
    productId: product._id,
    variantId: product.variants[offer.on]!._id,
    discountType: "percent",
    discountValue: offer.percent,
    startAt: new Date(Date.now() + (offer.from ?? -HOUR)),
    endAt: new Date(Date.now() + (offer.to ?? HOUR)),
    isActive: true,
  });
  return { product, detail: (await getProductDetailBySlug(slug))! };
}

beforeAll(() => connectToDatabase());
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await AmazingOffer.deleteMany({ productId: { $in: products } });
    await Cart.deleteMany({ user });
    await Product.collection.deleteMany({ _id: { $in: products } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: قیمت صفحه محصول با شگفت‌انگیز (FIX-021)", () => {
  it("هر اندازه همان قیمتی را نشان می‌دهد که سبد می‌گیرد و صفحه با اندازه شگفت‌انگیز باز می‌شود", async () => {
    const { product, detail } = await seed({ on: 1, percent: 30 });
    expect(detail.variants.map((v) => v.finalPrice)).toEqual([900, 1400]);
    expect(detail.defaultVariantId).toBe(String(product.variants[1]!._id));
    expect(detail.price).toEqual({ basePrice: 2000, finalPrice: 1400 });
    expect(detail.amazingOffer).not.toBeNull();

    const cart = await Cart.create({
      user,
      items: product.variants.map((v) => ({ product: product._id, variantId: v._id, quantity: 1 })),
    });
    await recalculateCart(cart);
    expect(cart.items.map((i) => i.finalUnitPrice)).toEqual(detail.variants.map((v) => v.finalPrice));
  });

  it("تخفیف خود اندازه اگر بیشتر باشد می‌ماند", async () => {
    const { detail } = await seed({ on: 0, percent: 5 });
    expect(detail.variants[0]!.finalPrice).toBe(900);
  });

  it("شگفت‌انگیز شروع‌نشده یا تمام‌شده روی قیمت اثر ندارد", async () => {
    const future = await seed({ on: 1, percent: 30, from: HOUR, to: 2 * HOUR });
    const past = await seed({ on: 1, percent: 30, from: -2 * HOUR, to: -HOUR });
    for (const { product, detail } of [future, past]) {
      expect(detail.variants.map((v) => v.finalPrice)).toEqual([900, 2000]);
      expect(detail.defaultVariantId).toBe(String(product.variants[0]!._id));
    }
  });

  it("اندازه شگفت‌انگیز اگر ناموجود باشد، صفحه با اندازه موجود باز می‌شود", async () => {
    const { product, detail } = await seed({ on: 1, percent: 30 }, 0);
    expect(detail.defaultVariantId).toBe(String(product.variants[0]!._id));
  });
});

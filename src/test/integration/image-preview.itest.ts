import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import sharp from "sharp";

const h = vi.hoisted(() => ({ actorId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async () => ({ user: { _id: h.actorId, id: h.actorId }, response: null }),
}));

import { PATCH } from "@/app/api/v1/products/[id]/route";
import { recalculateCart, serializeCart } from "@/lib/cart/cart-service";
import { connectToDatabase } from "@/lib/db/connect";
import { buildMeshPreview } from "@/lib/media/mesh-preview";
import { mediaUrl } from "@/lib/media/storage";
import { getProductDetailBySlug } from "@/lib/storefront/get-product-detail";
import { toProductCard } from "@/lib/storefront/homepage-products";
import { Cart } from "@/models/Cart";
import { Category } from "@/models/Category";
import { Product } from "@/models/Product";

const user = new mongoose.Types.ObjectId();
const slug = `itest-image-preview-${Date.now()}`;
let category: mongoose.Types.ObjectId;
let productId: mongoose.Types.ObjectId;

const image = (n: number, blurDataUrl?: string) => {
  const publicId = `products/00000000-0000-4000-8000-00000000000${n}.webp`;
  return { url: mediaUrl(publicId), publicId, ...(blurDataUrl ? { blurDataUrl } : {}) };
};

function save(images: unknown[]) {
  return PATCH(
    new Request("http://test", { method: "PATCH", body: JSON.stringify({ status: "published", images }) }),
    { params: Promise.resolve({ id: String(productId) }) },
  );
}

beforeAll(async () => {
  h.actorId = String(user);
  await connectToDatabase();
  category = (await Category.create({ name: "تست", slug }))._id;
  const product = await Product.create({
    title: "فرش تست",
    slug,
    category,
    status: "published",
    variants: [{ unit: "۶ متری", price: 1000, stock: 5, isActive: true }],
  });
  productId = product._id;
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Cart.deleteMany({ user });
    await Product.collection.deleteMany({ _id: productId });
    await Category.deleteMany({ _id: category });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: پیش‌نمایش mesh gradient تصویر محصول (FIX-026)", () => {
  it("از فرم پنل ذخیره می‌شود و به صفحه محصول، کارت و سبد می‌رسد", async () => {
    const red = await sharp({ create: { width: 60, height: 80, channels: 3, background: "#b91c1c" } }).webp().toBuffer();
    const preview = await buildMeshPreview(red);
    // تصویر دوم مثل تصویرهای قبل از این تغییر، پیش‌نمایش ندارد.
    expect((await save([image(1, preview), image(2)])).status).toBe(200);

    const detail = (await getProductDetailBySlug(slug))!;
    expect(detail.images.map((i) => i.blurDataUrl)).toEqual([preview, null]);

    const lean = (await Product.findById(productId).lean())!;
    const card = toProductCard(lean as never, lean.variants[0]!, new Map(), null);
    expect(card.product.imageBlurDataUrl).toBe(preview);

    const cart = await Cart.create({
      user,
      items: [{ product: productId, variantId: lean.variants[0]!._id, quantity: 1 }],
    });
    const totals = await recalculateCart(cart);
    expect(serializeCart(cart, totals).items[0]!.product!.imageBlurDataUrl).toBe(preview);
  });

  it("پیش‌نمایشی که از آپلودر نیامده رد می‌شود و محصول عوض نمی‌شود", async () => {
    const before = (await Product.findById(productId).lean())!.images;
    for (const bad of ['x"); background: url(https://evil.test/a', "https://evil.test/a.webp", `data:image/webp;base64,${"A".repeat(3000)}`]) {
      expect((await save([image(1, bad)])).status).toBe(422);
    }
    expect((await Product.findById(productId).lean())!.images).toEqual(before);
  });
});

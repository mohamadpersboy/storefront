import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { getFavoriteProductCards, getProductCardsByIds } from "@/lib/storefront/get-favorite-products";
import { mergeFavorites } from "@/lib/storefront/merge-favorites";
import { Favorite } from "@/models/Favorite";
import { Product } from "@/models/Product";

const run = Date.now().toString(36);
let user = "";
let a = "", b = "", c = "", draft = "";

async function makeProduct(name: string, patch: Record<string, unknown> = {}) {
  const [doc] = await Product.create([
    {
      title: `علاقه‌مندی ${name}`,
      slug: `fav-${run}-${name}`,
      category: new mongoose.Types.ObjectId(),
      images: [{ url: "https://media.example.invalid/x.webp", publicId: "x" }],
      variants: [{ unit: "تخته", price: 1000, stock: 1 }],
      status: "published",
      ...patch,
    },
  ]);
  return String(doc._id);
}
const saved = async () =>
  (await Favorite.find({ user }).sort({ createdAt: -1 }).lean()).map((f) => String(f.product));

beforeAll(async () => {
  await connectToDatabase();
  await Favorite.init();
  [a, b, c] = [await makeProduct("a"), await makeProduct("b"), await makeProduct("c")];
  draft = await makeProduct("d", { status: "draft" });
});
beforeEach(() => {
  user = String(new mongoose.Types.ObjectId());
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Favorite.deleteMany({ product: { $in: [a, b, c, draft] } });
    await Product.deleteMany({ slug: new RegExp(`^fav-${run}-`) });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: انتقال علاقه‌مندی مهمان به حساب", () => {
  it("فقط موردهای تازه اضافه می‌شوند و مورد قبلی حساب دست نمی‌خورد", async () => {
    const createdAt = new Date("2026-01-01T00:00:00Z");
    await Favorite.create({ user, product: a, createdAt });

    expect(await mergeFavorites(user, [b, a, c, b])).toEqual({ added: 2 });
    expect(await saved()).toEqual([b, c, a]);
    expect((await Favorite.findOne({ user, product: a }).lean())?.createdAt).toEqual(createdAt);
    expect(await mergeFavorites(user, [b, a, c])).toEqual({ added: 0 });

    const page = await getFavoriteProductCards(user, 1);
    expect([page.total, page.items.map((i) => i.id)]).toEqual([3, [b, c, a]]);
  });

  it("محصول منتشرنشده یا ناموجود در دیتابیس اضافه نمی‌شود", async () => {
    const missing = String(new mongoose.Types.ObjectId());
    expect(await mergeFavorites(user, [draft, missing, a])).toEqual({ added: 1 });
    expect(await saved()).toEqual([a]);
    expect((await getProductCardsByIds([draft, c, a])).map((i) => i.id)).toEqual([c, a]);
  });

  it("ده انتقال هم‌زمان تکراری نمی‌سازد و خطا نمی‌دهد", async () => {
    await Promise.all(Array.from({ length: 10 }, () => mergeFavorites(user, [a, b, c])));
    expect(await saved()).toHaveLength(3);
  });
});

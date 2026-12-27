import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { getCategoryFacets, getCategoryProducts } from "@/lib/storefront/category-listing";
import { Brand } from "@/models/Brand";
import { Product } from "@/models/Product";

/** FIX-041 روی MongoDB واقعی: محصول حذف‌شده در فهرست‌های سایت دیده نمی‌شود. */
const tag = `cld-${Date.now()}`;
const category = new mongoose.Types.ObjectId();

async function addProduct(name: string, shaneh: string) {
  const brand = await Brand.create({ name: `${tag}-${name}`, slug: `${tag}-${name}` });
  return Product.create({
    title: `${tag} ${name}`,
    slug: `${tag}-${name}`,
    category,
    brand: brand._id,
    status: "published",
    images: [{ url: "https://media.example.invalid/a.webp", publicId: "a" }],
    variants: [{ unit: "تخته", price: 10_000, stock: 1, attributes: [{ name: "شانه", value: shaneh }] }],
  });
}

async function clean() {
  await Product.collection.deleteMany({ slug: { $regex: `^${tag}` } });
  await Brand.deleteMany({ slug: { $regex: `^${tag}` } });
}

/** `null` همان صفحه «همه محصولات» است؛ جستجو آن را به داده همین تست محدود می‌کند. */
const list = (categoryIds: string[] | null) =>
  getCategoryProducts({ categoryIds, brandSlugs: [], attrs: [], search: tag, sort: "default", page: 1, limit: 12 });

beforeAll(async () => {
  await connectToDatabase();
  await addProduct("live", "700");
  const deleted = await addProduct("deleted", "1200");
  deleted.deletedAt = new Date();
  await deleted.save();
});
afterAll(async () => {
  await clean();
  await mongoose.disconnect();
});

describe("category listing hides deleted products (FIX-041)", () => {
  it.each([
    ["all products", null],
    ["one category", [String(category)]],
  ])("%s: neither the cards nor the total count include it", async (_name, categoryIds) => {
    const { items, pagination } = await list(categoryIds);
    expect(items.map((item) => item.product.slug)).toEqual([`${tag}-live`]);
    expect(pagination.totalDocs).toBe(1);
  });

  it("filter options come only from products that still exist", async () => {
    const facets = await getCategoryFacets([String(category)]);
    expect(facets.brands.map((brand) => brand.slug)).toEqual([`${tag}-live`]);
    expect(facets.attributes).toEqual([{ name: "شانه", values: ["700"] }]);
  });
});

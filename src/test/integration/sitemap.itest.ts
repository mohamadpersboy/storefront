import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import sitemap from "@/app/sitemap";
import { connectToDatabase } from "@/lib/db/connect";
import { Category } from "@/models/Category";
import { Product } from "@/models/Product";

/** FIX-003: sitemap روی MongoDB واقعی. */
const tag = `itest-seo-${Date.now()}`;

beforeAll(async () => {
  await connectToDatabase();
  const variants = [{ unit: "تخته", price: 1000, stock: 1, isActive: true }];
  const category = new mongoose.Types.ObjectId();
  await Product.create([
    { title: "فرش الف", slug: `${tag}-live`, category, status: "published", variants },
    { title: "فرش ب", slug: `${tag}-draft`, category, status: "draft", variants },
    { title: "فرش پ", slug: `${tag}-archived`, category, status: "archived", variants },
    { title: "فرش ت", slug: `${tag}-deleted`, category, status: "published", variants, deletedAt: new Date() },
  ]);
  await Category.create([
    { name: "فعال", slug: `${tag}-cat-on`, isActive: true },
    { name: "غیرفعال", slug: `${tag}-cat-off`, isActive: false },
  ]);
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Product.collection.deleteMany({ slug: { $regex: `^${tag}` } });
    await Category.deleteMany({ slug: { $regex: `^${tag}` } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: sitemap", () => {
  it("فقط محصول منتشرشده و دسته فعال، همه با https://saghatchi.ir", async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls.filter((url) => url.includes(tag))).toEqual([
      `https://saghatchi.ir/categories/${tag}-cat-on`,
      `https://saghatchi.ir/products/${tag}-live`,
    ]);
    expect(urls).toContain("https://saghatchi.ir/about");
    expect(urls.every((url) => new URL(url).origin === "https://saghatchi.ir")).toBe(true);
    expect(urls.some((url) => /dashboard|\/api|account|cart|orders|\/pay|login/.test(new URL(url).pathname))).toBe(false);
  });
});

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import { PATCH } from "@/app/api/v1/categories/[id]/route";
import { PATCH as REORDER, POST } from "@/app/api/v1/categories/route";
import { connectToDatabase } from "@/lib/db/connect";
import { getHomepageCategorySections } from "@/lib/storefront/homepage-products";
import { Category } from "@/models/Category";
import { Product } from "@/models/Product";
import { User } from "@/models/User";

/** ترتیب دسته‌بندی‌ها روی MongoDB واقعی. */
const tag = `co-${Date.now()}`;
let userId: mongoose.Types.ObjectId;
const params = (id: unknown) => ({ params: Promise.resolve({ id: String(id) }) });
const request = (body: unknown) =>
  new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify(body) });
async function clean() {
  await Category.deleteMany({ slug: { $regex: `^${tag}` } });
  await Product.collection.deleteMany({ slug: { $regex: `^${tag}` } });
}
/** بقیه تست‌ها ممکن است دسته‌ای جا گذاشته باشند؛ فقط دسته‌های همین فایل مقایسه می‌شوند. */
async function order(parentId: mongoose.Types.ObjectId) {
  const rows = await Category.find({ parentId, slug: { $regex: `^${tag}` } }).sort({ sortOrder: 1 }).lean();
  return rows.map((c) => c.slug.slice(tag.length + 1));
}
const reorder = async (parentId: unknown, ids: unknown[]) => {
  const res = await REORDER(request({ parentId: parentId ? String(parentId) : null, categoryIds: ids.map(String) }));
  return { status: res.status, body: await res.json() };
};

beforeAll(async () => {
  await connectToDatabase();
  const user = await User.create({ phoneNumber: `09946${String(Date.now()).slice(-6)}`, role: "admin" });
  userId = user._id;
  session.user = user;
});
beforeEach(clean);
afterAll(async () => {
  await clean();
  await User.deleteOne({ _id: userId });
  await mongoose.disconnect();
});

describe("editing a subcategory (FIX-039)", () => {
  it("keeps its display order and inactive state when the request leaves them out", async () => {
    const parent = await Category.create({ name: "دستباف", slug: `${tag}-p` });
    const child = await Category.create({
      name: "ابریشمی", slug: `${tag}-c`, parentId: parent._id, sortOrder: 3, isActive: false,
    });

    const body = { name: "ابریشمی نو", slug: `${tag}-c`, parentId: String(parent._id) };
    expect((await PATCH(request(body), params(child._id))).status).toBe(200);
    expect(await Category.findById(child._id).lean()).toMatchObject({
      name: "ابریشمی نو", sortOrder: 3, isActive: false,
    });
  });
});

describe("ordering with arrows (FIX-040)", () => {
  it("reorders tied siblings, ignores strangers and keeps an unlisted sibling last", async () => {
    const parent = await Category.create({ name: "دستباف", slug: `${tag}-p` });
    const [a, b, c] = await Promise.all(
      ["a", "b", "c"].map((s) => Category.create({ name: "دسته", slug: `${tag}-${s}`, parentId: parent._id })),
    );
    const stranger = await Category.create({ name: "دیگر", slug: `${tag}-x`, sortOrder: 7 });

    expect((await reorder(parent._id, [b._id, stranger._id, a._id])).status).toBe(200);
    expect(await order(parent._id)).toEqual(["b", "a", "c"]);
    expect((await Category.findById(stranger._id).lean())!.sortOrder).toBe(7);
    expect((await reorder(parent._id, [a._id, a._id])).status).toBe(422);
    expect(await Category.findById(c._id).lean()).toMatchObject({ sortOrder: 2 });
  });

  it("puts a new category and one moved to another parent after their siblings", async () => {
    const parent = await Category.create({ name: "دستباف", slug: `${tag}-p` });
    await Category.create({ name: "دسته", slug: `${tag}-a`, parentId: parent._id, sortOrder: 4 });
    const other = await Category.create({ name: "دیگر", slug: `${tag}-x`, sortOrder: 0 });

    const created = await POST(
      new Request("http://localhost/api", {
        method: "POST",
        body: JSON.stringify({ name: "دسته", slug: `${tag}-b`, parentId: String(parent._id), sortOrder: 0 }),
      }),
    );
    expect(created.status).toBe(201);
    expect((await PATCH(request({ parentId: String(parent._id) }), params(other._id))).status).toBe(200);
    expect(await order(parent._id)).toEqual(["a", "b", "x"]);
  });

  it("gives every homepage category a product row, in the panel's order", async () => {
    const make = (slug: string, sortOrder: number, showOnHomepage = true) =>
      Category.create({ name: slug, slug: `${tag}-${slug}`, showOnHomepage, sortOrder });
    const [zero, five, hidden] = [await make("zero", 0), await make("five", 5), await make("hidden", 0, false)];
    for (const category of [zero, five, hidden]) {
      await Product.collection.insertOne({
        title: "فرش", slug: `${tag}-${category.slug}`, category: category._id, status: "published",
        deletedAt: null, createdAt: new Date(), images: [{ url: "https://media.example.invalid/a.webp" }],
        variants: [{ _id: new mongoose.Types.ObjectId(), price: 1000, stock: 1, isActive: true, unit: "تخته" }],
      });
    }
    const rows = async () =>
      (await getHomepageCategorySections()).map((s) => s.name).filter((n) => ["zero", "five", "hidden"].includes(n));

    expect(await rows()).toEqual(["zero", "five"]);
    expect((await reorder(null, [five._id, zero._id])).status).toBe(200);
    expect(await rows()).toEqual(["five", "zero"]);
  });
});

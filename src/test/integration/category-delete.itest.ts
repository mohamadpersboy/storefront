import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import { DELETE, PATCH } from "@/app/api/v1/categories/[id]/route";
import { PATCH as BRAND_PATCH } from "@/app/api/v1/brands/[id]/route";
import { connectToDatabase } from "@/lib/db/connect";
import { Brand } from "@/models/Brand";
import { Category } from "@/models/Category";
import { Product } from "@/models/Product";
import { User } from "@/models/User";

/** FIX-037 و FIX-038 روی MongoDB واقعی. */
const tag = `cd-${Date.now()}`;
let userId: mongoose.Types.ObjectId;
const params = (id: unknown) => ({ params: Promise.resolve({ id: String(id) }) });
const remove = async (id: unknown) => {
  const res = await DELETE(new Request("http://localhost/api"), params(id));
  return { status: res.status, body: await res.json() };
};
const request = (body: unknown) =>
  new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify(body) });
const addProduct = (category: unknown, extra = {}) =>
  Product.collection.insertOne({
    title: "فرش", slug: `${tag}-${new mongoose.Types.ObjectId()}`, category, deletedAt: null, ...extra,
  });

async function clean() {
  await Product.collection.deleteMany({ slug: { $regex: `^${tag}` } });
  await Category.deleteMany({ slug: { $regex: `^${tag}` } });
  await Brand.deleteMany({ slug: { $regex: `^${tag}` } });
}

beforeAll(async () => {
  await connectToDatabase();
  const user = await User.create({ phoneNumber: `09945${String(Date.now()).slice(-6)}`, role: "admin" });
  userId = user._id;
  session.user = user;
});
beforeEach(clean);
afterAll(async () => {
  await clean();
  await User.deleteOne({ _id: userId });
  await mongoose.disconnect();
});

describe("category delete (FIX-038)", () => {
  it("refuses while the category or a subcategory has products, and deletes nothing", async () => {
    const parent = await Category.create({ name: "دستباف", slug: `${tag}-p` });
    const child = await Category.create({ name: "ابریشمی", slug: `${tag}-c`, parentId: parent._id });
    await addProduct(child._id, { status: "draft" });

    for (const id of [parent._id, child._id]) {
      const { status, body } = await remove(id);
      expect(status).toBe(409);
      expect(body.message).toContain("۱ محصول");
    }
    expect(await Category.countDocuments({ slug: { $regex: `^${tag}` } })).toBe(2);
  });

  it("deletes when only soft-deleted or other categories' products exist", async () => {
    const parent = await Category.create({ name: "دستباف", slug: `${tag}-p` });
    await Category.create({ name: "ابریشمی", slug: `${tag}-c`, parentId: parent._id });
    const other = await Category.create({ name: "ماشینی", slug: `${tag}-o` });
    await addProduct(parent._id, { deletedAt: new Date() });
    await addProduct(other._id);

    expect((await remove(parent._id)).status).toBe(200);
    expect((await Category.find({ slug: { $regex: `^${tag}` } })).map((c) => c.slug)).toEqual([`${tag}-o`]);
  });
});

describe("editing without touching the image (FIX-037)", () => {
  const image = {
    imageUrl: "https://media.saghatchi.ir/x.webp", imagePublicId: "x.webp", imageBlurDataUrl: "data:x",
  };
  it("keeps the stored image of a category and a brand", async () => {
    const category = await Category.create({ name: "دستباف", slug: `${tag}-i`, ...image });
    const brand = await Brand.create({ name: "کاشان", slug: `${tag}-b`, ...image });
    expect((await PATCH(request({ name: "دستباف نو", parentId: null }), params(category._id))).status).toBe(200);
    expect((await BRAND_PATCH(request({ name: "کاشان نو" }), params(brand._id))).status).toBe(200);
    expect((await Category.findById(category._id).lean())!).toMatchObject({ name: "دستباف نو", ...image });
    expect((await Brand.findById(brand._id).lean())!).toMatchObject({ name: "کاشان نو", ...image });
  });
});

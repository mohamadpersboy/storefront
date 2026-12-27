import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import { PATCH } from "@/app/api/v1/categories/[id]/route";
import { connectToDatabase } from "@/lib/db/connect";
import { Category } from "@/models/Category";
import { User } from "@/models/User";

/** ترتیب دسته‌بندی‌ها روی MongoDB واقعی. */
const tag = `co-${Date.now()}`;
let userId: mongoose.Types.ObjectId;
const params = (id: unknown) => ({ params: Promise.resolve({ id: String(id) }) });
const request = (body: unknown) =>
  new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify(body) });
const clean = () => Category.deleteMany({ slug: { $regex: `^${tag}` } });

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

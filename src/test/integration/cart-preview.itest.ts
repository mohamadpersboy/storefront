import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import { GET } from "@/app/api/v1/cart/preview/route";
import { getOrCreateCart, recalculateCart } from "@/lib/cart/cart-service";
import { connectToDatabase } from "@/lib/db/connect";
import { Cart } from "@/models/Cart";
import { Product } from "@/models/Product";
import { User } from "@/models/User";

/** FIX-049 روی MongoDB واقعی: پاپ‌آپ سبد فقط می‌خواند. */
const tag = `itest-cart-preview-${Date.now()}`;
let userId = "";

async function makeProduct(name: string, slug: string) {
  return Product.create({
    title: name,
    slug: `${tag}-${slug}`,
    category: new mongoose.Types.ObjectId(),
    status: "published",
    images: [{ url: "https://media.example.invalid/a.webp", publicId: "a" }],
    variants: [{ unit: "۱۲ متری", price: 1000, stock: 5, isActive: true }],
  });
}

const preview = async () => (await (await GET()).json()).data;

beforeAll(async () => {
  await connectToDatabase();
  const user = await User.create({ phoneNumber: `09941${String(Date.now()).slice(-6)}`, role: "customer" });
  userId = user.id;
  session.user = user;
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Cart.deleteMany({ user: userId });
    await Product.collection.deleteMany({ slug: { $regex: `^${tag}` } });
    await User.collection.deleteMany({ _id: new mongoose.Types.ObjectId(userId) });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: پاپ‌آپ سبد خرید", () => {
  it("برای کاربر بدون سبد، سبد نمی‌سازد و مهمان ۴۰۱ می‌گیرد", async () => {
    expect(await preview()).toEqual({ items: [], cartTotal: 0 });
    expect(await Cart.countDocuments({ user: userId })).toBe(0);

    const user = session.user;
    session.user = null;
    expect((await GET()).status).toBe(401);
    session.user = user;
  });

  it("قیمت و موجودی تازه را نشان می‌دهد ولی هشدار تغییر صفحه سبد را مصرف نمی‌کند", async () => {
    const [first, second] = [await makeProduct("فرش الف", "a"), await makeProduct("فرش ب", "b")];
    const cart = await getOrCreateCart(userId);
    for (const product of [first, second]) {
      cart.items.push({ product: product._id, variantId: product.variants[0]!._id, quantity: 2 } as never);
    }
    await recalculateCart(cart);
    await cart.save();
    const stored = await Cart.collection.findOne({ _id: cart._id });

    await Product.updateOne({ _id: first._id }, { "variants.0.price": 1500 });
    await Product.updateOne({ _id: second._id }, { "variants.0.stock": 0 });

    const data = await preview();
    expect(data.items.map((i: { title: string }) => i.title)).toEqual(["فرش ب", "فرش الف"]);
    expect(data.items[0]).toMatchObject({ isAvailable: false, slug: null });
    expect(data.items[1]).toMatchObject({ isAvailable: true, itemTotal: 3000, quantity: 2 });
    expect(data.cartTotal).toBe(3000);

    // سند سبد دست نخورده است، پس صفحه سبد هنوز تغییر قیمت را می‌بیند.
    expect(await Cart.collection.findOne({ _id: cart._id })).toEqual(stored);
    const { changes } = await recalculateCart(await getOrCreateCart(userId), { review: true });
    expect(changes).toContainEqual(expect.objectContaining({ previousPrice: 1000 }));
  });
});

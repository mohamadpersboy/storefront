import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose, { type HydratedDocument } from "mongoose";

const h = vi.hoisted(() => ({ actorId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async () => ({ user: { _id: h.actorId, id: h.actorId }, response: null }),
}));

import { PATCH } from "@/app/api/v1/products/[id]/route";
import { connectToDatabase } from "@/lib/db/connect";
import { releaseStock, reserveStock } from "@/lib/orders/reserve-stock";
import { Category } from "@/models/Category";
import { Notification } from "@/models/Notification";
import { Product, type IProduct } from "@/models/Product";
import { StockAlert } from "@/models/StockAlert";

const actor = new mongoose.Types.ObjectId();
const products: mongoose.Types.ObjectId[] = [];
let category: mongoose.Types.ObjectId;
let seq = 0;

async function seed(stock: number) {
  const product = await Product.create({
    title: "فرش تست",
    slug: `itest-stock-edit-${Date.now()}-${seq++}`,
    category,
    status: "published",
    variants: [
      { unit: "۶ متری", price: 1000, stock, isActive: true },
      { unit: "۱۲ متری", price: 2000, stock: 5, isActive: true },
    ],
  });
  products.push(product._id);
  return product;
}

/** اندازه‌ها همان‌طور که فرم باز پنل می‌فرستد؛ `typed` عددی است که مدیر نوشته. */
const openForm = (product: IProduct, typed?: number) =>
  product.variants.map((v, i) => ({
    id: String(v._id),
    unit: v.unit,
    price: v.price,
    stock: i === 0 && typed !== undefined ? typed : v.stock,
    initialStock: v.stock,
  }));

const patch = (id: unknown, variants: unknown[], extra: object = {}) =>
  PATCH(
    new Request("http://test", {
      method: "PATCH",
      body: JSON.stringify({ status: "published", variants, ...extra }),
    }),
    { params: Promise.resolve({ id: String(id) }) },
  );

const line = (product: HydratedDocument<IProduct>, quantity: number) => [
  { product: product._id, variantId: product.variants[0]!._id!, title: "t", quantity },
];
const stocks = async (id: unknown) =>
  (await Product.findById(id).lean())!.variants.map((v) => v.stock);

beforeAll(async () => {
  h.actorId = String(actor);
  await connectToDatabase();
  category = (await Category.create({ name: "تست", slug: `itest-stock-edit-${Date.now()}` }))._id;
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Notification.deleteMany({ user: actor });
    await StockAlert.deleteMany({ user: actor });
    await Product.collection.deleteMany({ _id: { $in: products } });
    await Category.deleteMany({ _id: category });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: موجودی هنگام ذخیره فرم باز محصول (FIX-025)", () => {
  it("موجودیِ دست‌نخورده، فروش و لغوِ بعد از باز شدن فرم را پاک نمی‌کند", async () => {
    const product = await seed(5);
    await reserveStock(line(product, 2));
    expect((await patch(product._id, openForm(product))).status).toBe(200);
    expect(await stocks(product._id)).toEqual([3, 5]);

    await releaseStock(line(product, 4));
    expect((await patch(product._id, openForm(product))).status).toBe(200);
    expect(await stocks(product._id)).toEqual([7, 5]);
  });

  it("اندازه‌ای که در این فاصله تمام شده ناموجود می‌ماند و اعلان اشتباه ندارد", async () => {
    const product = await seed(1);
    await reserveStock(line(product, 1));
    await StockAlert.create({ user: actor, product: product._id, variantId: product.variants[0]!._id });
    expect((await patch(product._id, openForm(product))).status).toBe(200);
    expect(await stocks(product._id)).toEqual([0, 5]);
    expect(await Notification.countDocuments({ user: actor })).toBe(0);
  });

  it("عدد تازه مدیر ذخیره می‌شود، اگر موجودی در این فاصله عوض نشده باشد", async () => {
    const product = await seed(5);
    expect((await patch(product._id, openForm(product, 9))).status).toBe(200);
    expect(await stocks(product._id)).toEqual([9, 5]);
  });

  it("عدد تازه مدیر روی موجودیِ عوض‌شده: چیزی ذخیره نمی‌شود و عدد فعلی برمی‌گردد", async () => {
    const product = await seed(5);
    const id = String(product.variants[0]!._id);
    await reserveStock(line(product, 2));

    const res = await patch(product._id, openForm(product, 9), { title: "عنوان تازه" });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.errors).toEqual({ [id]: ["3"] });
    expect(body.message).toContain("۶ متری");
    expect(await stocks(product._id)).toEqual([3, 5]);
    expect((await Product.findById(product._id).lean())!.title).toBe("فرش تست");

    // ذخیره دوباره، بعد از دیدن عدد تازه
    const [first, second] = openForm(product, 9);
    expect((await patch(product._id, [{ ...first, initialStock: 3 }, second])).status).toBe(200);
    expect(await stocks(product._id)).toEqual([9, 5]);
  });

  it("فروش هم‌زمان با خودِ ذخیره گم نمی‌شود", async () => {
    const product = await seed(100);
    const sales = Array.from({ length: 20 }, () => reserveStock(line(product, 1)));
    const saves = Array.from({ length: 10 }, () => patch(product._id, openForm(product)));
    await Promise.all(sales);
    expect((await Promise.all(saves)).map((r) => r.status)).toEqual(Array(10).fill(200));
    expect(await stocks(product._id)).toEqual([80, 5]);
  });

  it("اندازه تازه موجودی خودش را می‌گیرد", async () => {
    const product = await seed(5);
    await patch(product._id, [...openForm(product), { unit: "۹ متری", price: 1, stock: 4 }]);
    expect(await stocks(product._id)).toEqual([5, 5, 4]);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const h = vi.hoisted(() => ({ actorId: "", customerId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async () => ({ user: { _id: h.actorId, id: h.actorId, fullName: "ادمین" }, response: null }),
  requireAuthenticatedUser: async () => ({ user: { id: h.customerId }, response: null }),
}));

import { PATCH as patchOrderStatus } from "@/app/api/v1/orders/[id]/status/route";
import { PATCH as patchProduct } from "@/app/api/v1/products/[id]/route";
import type { OrderStatus } from "@/lib/constants/order-status";
import { DELETE as cancelAlert, POST as requestAlert } from "@/app/api/v1/stock-alerts/route";
import { connectToDatabase } from "@/lib/db/connect";
import { ActivityLog } from "@/models/ActivityLog";
import { Category } from "@/models/Category";
import { Color } from "@/models/Color";
import { Favorite } from "@/models/Favorite";
import { Notification } from "@/models/Notification";
import { Order } from "@/models/Order";
import { Product, type ProductStatus } from "@/models/Product";
import { StockAlert } from "@/models/StockAlert";
import { Wallet } from "@/models/Wallet";

const actor = new mongoose.Types.ObjectId();
const fan = new mongoose.Types.ObjectId();
const otherFan = new mongoose.Types.ObjectId();
const visitor = new mongoose.Types.ObjectId();
const products: mongoose.Types.ObjectId[] = [];
let category: mongoose.Types.ObjectId;
let color: mongoose.Types.ObjectId;
let seq = 0;

async function seed(stocks: [number, number], status: ProductStatus = "published") {
  const product = await Product.create({
    title: "فرش افشان",
    slug: `itest-back-in-stock-${Date.now()}-${seq++}`,
    category,
    status,
    variants: [
      { unit: "۶ متری", price: 1000, stock: stocks[0], isActive: true, colorId: color },
      { unit: "۱۲ متری", price: 2000, stock: stocks[1], isActive: true },
    ],
  });
  products.push(product._id);
  await Favorite.create([
    { user: fan, product: product._id },
    { user: otherFan, product: product._id },
  ]);
  return product;
}

/** همان چیزی که فرم پنل می‌فرستد. */
async function saveStocks(id: unknown, stocks: number[], status = "published") {
  const { variants } = (await Product.findById(id).lean())!;
  const res = await patchProduct(
    new Request("http://test", {
      method: "PATCH",
      body: JSON.stringify({
        status,
        variants: variants.map((v, i) => ({
          id: String(v._id), unit: v.unit, price: v.price, stock: stocks[i],
          colorId: v.colorId ? String(v.colorId) : null,
        })),
      }),
    }),
    { params: Promise.resolve({ id: String(id) }) },
  );
  expect(res.status).toBe(200);
}

const notices = (product: mongoose.Types.ObjectId, user = fan) =>
  Notification.find({ user, type: "back_in_stock", "ref.id": product }).sort({ createdAt: 1 }).lean();

async function closeOrder(product: { _id: mongoose.Types.ObjectId }, variantId: mongoose.Types.ObjectId, quantity: number, from: OrderStatus, to: OrderStatus) {
  const line = { product: product._id, variantId, title: "t", unit: "u", unitPrice: 1000, quantity, lineTotal: 1000 * quantity };
  const order = await Order.create({
    orderNumber: 700_000_000 + Math.floor(Math.random() * 99_999_999),
    customer: actor,
    items: [line],
    shippingAddress: { recipientName: "ت", phoneNumber: "09120000000", province: "ت", city: "ت", addressLine: "آدرس", postalCode: "1234567890" },
    subtotal: 1000, shippingCost: 0, totalAmount: 1000, paymentMethod: "online",
    prepaymentPercent: 100, prepaymentAmount: 1000, remainingAmount: 0, status: from,
    statusHistory: [{ status: from, changedAt: new Date(), changedBy: actor, note: "" }],
  });
  const res = await patchOrderStatus(
    new Request("http://test", { method: "PATCH", body: JSON.stringify({ status: to }) }),
    { params: Promise.resolve({ id: String(order._id) }) },
  );
  expect(res.status).toBe(200);
}

beforeAll(async () => {
  h.actorId = String(actor);
  await connectToDatabase();
  category = (await Category.create({ name: "تست", slug: `itest-back-in-stock-${Date.now()}` }))._id;
  color = (await Color.create({ name: `کرم-${Date.now()}`, hexCode: "#EEDDCC" }))._id;
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Notification.deleteMany({ user: { $in: [actor, fan, otherFan, visitor] } });
    await StockAlert.deleteMany({ product: { $in: products } });
    await Favorite.deleteMany({ product: { $in: products } });
    await Order.deleteMany({ customer: actor });
    await Wallet.deleteMany({ user: actor });
    await ActivityLog.deleteMany({ actor });
    await Product.collection.deleteMany({ _id: { $in: products } });
    await Color.deleteMany({ _id: color });
    await Category.deleteMany({ _id: category });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: اعلان «دوباره موجود شد» (FIX-023)", () => {
  it("شارژ اندازه ناموجود در پنل، به هر علاقه‌مند یک اعلان با لینک محصول می‌دهد", async () => {
    const product = await seed([0, 4]);
    await saveStocks(product._id, [3, 9]);

    const [notice, ...rest] = await notices(product._id);
    expect(rest).toEqual([]);
    expect(notice!.link).toBe(`/products/${product.slug}`);
    expect(notice!.content).toContain("فرش افشان");
    expect(notice!.content).toMatch(/۶ متری کرم/);
    expect(notice!.content).not.toContain("۱۲ متری");
    expect(await notices(product._id, otherFan)).toHaveLength(1);
    expect(await notices(product._id, actor)).toHaveLength(0);
  });

  it("دو اندازه با هم یک اعلان می‌شوند؛ صفر و پر شدن دوباره در همان روز تکراری نمی‌سازد", async () => {
    const product = await seed([0, 0]);
    await saveStocks(product._id, [1, 1]);
    await saveStocks(product._id, [0, 0]);
    await saveStocks(product._id, [2, 2]);
    const list = await notices(product._id);
    expect(list).toHaveLength(1);
    expect(list[0]!.content).toContain("، ۱۲ متری");
  });

  it("موجودی که صفر نبوده یا محصول پیش‌نویس اعلان ندارد", async () => {
    const inStock = await seed([1, 1]);
    await saveStocks(inStock._id, [5, 5]);
    expect(await notices(inStock._id)).toHaveLength(0);

    const draft = await seed([0, 0], "draft");
    await saveStocks(draft._id, [5, 5], "draft");
    expect(await notices(draft._id)).toHaveLength(0);
  });

  it("لغو یا مرجوعی فقط وقتی اعلان می‌سازد که آن اندازه تمام شده بوده", async () => {
    const soldOut = await seed([0, 5]);
    await closeOrder(soldOut, soldOut.variants[0]!._id, 2, "confirmed", "cancelled");
    expect(await notices(soldOut._id)).toHaveLength(1);

    const returned = await seed([5, 0]);
    await closeOrder(returned, returned.variants[1]!._id, 1, "delivered", "returned");
    expect((await notices(returned._id))[0]!.content).toContain("۱۲ متری");

    const available = await seed([3, 5]);
    await closeOrder(available, available.variants[0]!._id, 2, "confirmed", "cancelled");
    expect(await notices(available._id)).toHaveLength(0);
  });

  it("«خبرم کن» فقط برای همان اندازه خبر می‌دهد، یک بار، و دوباره در همان روز هم قابل ثبت است", async () => {
    const product = await seed([0, 0]);
    const small = product.variants[0]!._id;
    const alert = (send: typeof requestAlert, variantId = small) => {
      h.customerId = String(visitor);
      return send(
        new Request("http://test", {
          method: "POST",
          body: JSON.stringify({ productId: String(product._id), variantId: String(variantId) }),
        }),
      ).then((res) => res!.status);
    };

    expect(await alert(requestAlert)).toBe(200);
    expect(await alert(requestAlert)).toBe(200);
    expect(await StockAlert.countDocuments({ product: product._id })).toBe(1);

    await saveStocks(product._id, [0, 3]);
    expect(await notices(product._id, visitor)).toHaveLength(0);

    await saveStocks(product._id, [2, 3]);
    const [notice] = await notices(product._id, visitor);
    expect(notice!.content).toContain("۶ متری");
    expect(notice!.content).not.toContain("۱۲ متری");
    expect(await StockAlert.countDocuments({ product: product._id })).toBe(0);
    expect(await alert(requestAlert)).toBe(409);

    await saveStocks(product._id, [0, 3]);
    await saveStocks(product._id, [2, 3]);
    expect(await notices(product._id, visitor)).toHaveLength(1);

    await saveStocks(product._id, [0, 3]);
    expect(await alert(requestAlert)).toBe(200);
    await saveStocks(product._id, [2, 3]);
    expect(await notices(product._id, visitor)).toHaveLength(2);

    await saveStocks(product._id, [0, 3]);
    expect(await alert(requestAlert)).toBe(200);
    expect(await alert(cancelAlert)).toBe(200);
    await saveStocks(product._id, [2, 3]);
    expect(await notices(product._id, visitor)).toHaveLength(2);
    expect(await alert(requestAlert, new mongoose.Types.ObjectId())).toBe(404);
  });

  it("کسی که هم علاقه‌مندی دارد هم «خبرم کن»، یک اعلان با همه اندازه‌ها می‌گیرد", async () => {
    const product = await seed([0, 0]);
    await StockAlert.create({ user: fan, product: product._id, variantId: product.variants[0]!._id });
    await saveStocks(product._id, [1, 1]);
    const list = await notices(product._id);
    expect(list).toHaveLength(1);
    expect(list[0]!.content).toContain("، ۱۲ متری");
  });

  it("اگر ساخت اعلان شکست بخورد، درخواست «خبرم کن» می‌ماند", async () => {
    const product = await seed([0, 0]);
    await StockAlert.create({ user: visitor, product: product._id, variantId: product.variants[0]!._id });
    const spy = vi.spyOn(Notification, "insertMany").mockRejectedValueOnce(new Error("boom"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await saveStocks(product._id, [1, 1]);
    expect(await StockAlert.countDocuments({ product: product._id })).toBe(1);
    spy.mockRestore();
    log.mockRestore();
  });

  it("شکست ساخت اعلان جلوی ذخیره محصول را نمی‌گیرد", async () => {
    const product = await seed([0, 0]);
    const spy = vi.spyOn(Favorite, "distinct").mockImplementationOnce(() => {
      throw new Error("boom");
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await saveStocks(product._id, [5, 5]);
    expect((await Product.findById(product._id).lean())!.variants[0]!.stock).toBe(5);
    expect(log).toHaveBeenCalled();
    spy.mockRestore();
    log.mockRestore();
  });
});

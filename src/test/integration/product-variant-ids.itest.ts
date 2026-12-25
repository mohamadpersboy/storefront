import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const h = vi.hoisted(() => ({ actorId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async () => ({ user: { _id: h.actorId, id: h.actorId }, response: null }),
}));

import { PATCH } from "@/app/api/v1/products/[id]/route";
import { POST } from "@/app/api/v1/products/route";
import { getLiveOffersByVariant, liveOfferKey } from "@/lib/cart/live-offers";
import { recalculateCart } from "@/lib/cart/cart-service";
import { connectToDatabase } from "@/lib/db/connect";
import { changeOrderStatus } from "@/lib/orders/change-order-status";
import { AmazingOffer } from "@/models/AmazingOffer";
import { Cart } from "@/models/Cart";
import { Category } from "@/models/Category";
import { Order } from "@/models/Order";
import { Product } from "@/models/Product";

const actor = new mongoose.Types.ObjectId();
const products: mongoose.Types.ObjectId[] = [];
let category: mongoose.Types.ObjectId;
let seq = 0;

async function seed() {
  const product = await Product.create({
    title: "فرش تست",
    slug: `itest-variant-ids-${Date.now()}-${seq++}`,
    category,
    status: "published",
    variants: [
      { unit: "۶ متری", price: 1000, stock: 5, isActive: true },
      { unit: "۱۲ متری", price: 2000, stock: 5, isActive: true },
    ],
  });
  products.push(product._id);
  return product;
}

/** همان چیزی که فرم پنل می‌فرستد. */
const formVariant = (v: { _id: unknown; unit: string; price: number; stock: number }) => ({
  id: String(v._id),
  unit: v.unit,
  price: v.price,
  stock: v.stock,
});

/** مثل فرم پنل، وضعیت هم همراه اندازه‌ها می‌رود (نبودنش محصول را پیش‌نویس می‌کند). */
async function save(id: unknown, variants: unknown[]) {
  const res = await PATCH(
    new Request("http://test", { method: "PATCH", body: JSON.stringify({ status: "published", variants }) }),
    { params: Promise.resolve({ id: String(id) }) },
  );
  expect(res.status).toBe(200);
  return (await Product.findById(id).lean())!.variants;
}

beforeAll(async () => {
  h.actorId = String(actor);
  await connectToDatabase();
  category = (await Category.create({ name: "تست", slug: `itest-variant-ids-${Date.now()}` }))._id;
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await AmazingOffer.deleteMany({ productId: { $in: products } });
    await Cart.deleteMany({ user: actor });
    await Order.deleteMany({ customer: actor });
    await Product.collection.deleteMany({ _id: { $in: products } });
    await Category.deleteMany({ _id: category });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: شناسه اندازه‌ها بعد از ذخیره محصول در پنل (FIX-019)", () => {
  it("ویرایش، جابه‌جایی، حذف و افزودن اندازه: شناسه قبلی‌ها ثابت می‌ماند", async () => {
    const product = await seed();
    const [a, b] = product.variants;
    const saved = await save(product._id, [
      { ...formVariant(b!), price: 2500 },
      { unit: "۹ متری", price: 1500, stock: 1 },
      formVariant(a!),
    ]);
    expect(saved.map((v) => v.price)).toEqual([2500, 1500, 1000]);
    expect(String(saved[0]!._id)).toBe(String(b!._id));
    expect(String(saved[2]!._id)).toBe(String(a!._id));
    expect([String(a!._id), String(b!._id)]).not.toContain(String(saved[1]!._id));

    const afterRemove = await save(product._id, [formVariant(a!)]);
    expect(afterRemove.map((v) => String(v._id))).toEqual([String(a!._id)]);
  });

  it("شگفت‌انگیز، سبد مشتری و برگشت موجودی بعد از ذخیره محصول سالم می‌مانند", async () => {
    const product = await seed();
    const variant = product.variants[0]!;
    await AmazingOffer.create({
      productId: product._id,
      variantId: variant._id,
      discountType: "percent",
      discountValue: 20,
      startAt: new Date(Date.now() - 60_000),
      endAt: new Date(Date.now() + 3_600_000),
      isActive: true,
    });
    const cart = await Cart.create({
      user: actor,
      items: [{ product: product._id, variantId: variant._id, quantity: 1 }],
    });
    const order = await Order.create({
      orderNumber: 700_000_000 + Math.floor(Math.random() * 99_999_999),
      customer: actor,
      items: [{ product: product._id, variantId: variant._id, title: "t", unit: "u", unitPrice: 1000, quantity: 2, lineTotal: 2000 }],
      shippingAddress: { recipientName: "ت", phoneNumber: "09120000000", province: "ت", city: "ت", addressLine: "آدرس", postalCode: "1234567890" },
      subtotal: 2000, shippingCost: 0, totalAmount: 2000, paymentMethod: "online",
      prepaymentPercent: 100, prepaymentAmount: 2000, remainingAmount: 0, status: "confirmed",
      statusHistory: [{ status: "confirmed", changedAt: new Date(), changedBy: actor, note: "" }],
    });

    const saved = await save(product._id, product.variants.map(formVariant));

    const offers = await getLiveOffersByVariant([String(product._id)]);
    expect(offers.get(liveOfferKey(product._id, saved[0]!._id))).toBeTruthy();

    await recalculateCart(cart);
    expect(cart.items[0]!.isAvailable).toBe(true);
    expect(cart.items[0]!.finalUnitPrice).toBe(800);

    const result = await changeOrderStatus({ orderId: String(order._id), nextStatus: "cancelled", note: "", actorId: String(actor) });
    expect(result.ok).toBe(true);
    expect((await Product.findById(product._id).lean())!.variants[0]!.stock).toBe(7);
  });

  it("شناسه ناشناس یا تکراری پذیرفته نمی‌شود و هر اندازه شناسه یکتا دارد", async () => {
    const product = await seed();
    const [a, b] = product.variants;
    const foreign = String(new mongoose.Types.ObjectId());
    const saved = await save(product._id, [formVariant(a!), formVariant(a!), { ...formVariant(b!), id: foreign }]);
    const ids = saved.map((v) => String(v._id));
    expect(ids[0]).toBe(String(a!._id));
    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain(foreign);
  });

  it("محصول تازه شناسه‌ای را که از بیرون آمده نمی‌گیرد", async () => {
    const id = String(new mongoose.Types.ObjectId());
    const res = await POST(new Request("http://test", {
      method: "POST",
      body: JSON.stringify({
        title: "فرش تازه", slug: `itest-variant-ids-new-${Date.now()}`, category: String(category),
        variants: [{ id, unit: "تخته", price: 1 }],
      }),
    }) as never);
    expect(res.status).toBe(201);
    const created = (await Product.findById((await res.json()).data.id).lean())!;
    products.push(created._id);
    expect(String(created.variants[0]!._id)).not.toBe(id);
  });
});

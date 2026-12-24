import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireAuthenticatedUser: async () => ({ user: { id: session.userId }, response: null }),
}));

import { POST as checkout } from "@/app/api/v1/checkout/route";
import { connectToDatabase } from "@/lib/db/connect";
import { getOrCreateCart, recalculateCart } from "@/lib/cart/cart-service";
import { AmazingOffer } from "@/models/AmazingOffer";
import { Cart } from "@/models/Cart";
import { Order } from "@/models/Order";
import { Product } from "@/models/Product";
import { User } from "@/models/User";

const newId = () => new mongoose.Types.ObjectId();
const tag = `itest-checkout-${Date.now()}`;
const productIds: mongoose.Types.ObjectId[] = [];
const userIds: mongoose.Types.ObjectId[] = [];

const address = {
  recipientName: "تست",
  phoneNumber: "09120000000",
  province: "تهران",
  city: "تهران",
  addressLine: "آدرس آزمایشی",
  plaque: "5",
  postalCode: "1234567890",
};

async function loginNewCustomer() {
  const seq = String(userIds.length).padStart(2, "0");
  const user = await User.create({ phoneNumber: `0991${String(Date.now()).slice(-5)}${seq}` });
  userIds.push(user._id);
  session.userId = String(user._id);
  return session.userId;
}

async function makeProduct(price: number) {
  const product = await Product.create({
    title: `فرش ${tag}`,
    slug: `${tag}-${productIds.length}`,
    category: newId(),
    status: "published",
    variants: [{ unit: "تخته", price, stock: 50, isActive: true }],
  });
  productIds.push(product._id);
  return product;
}

async function fillCart(lines: Array<{ product: InstanceType<typeof Product>; quantity: number }>) {
  const cart = await getOrCreateCart(session.userId);
  for (const { product, quantity } of lines) {
    cart.items.push({ product: product._id, variantId: product.variants[0]._id, quantity } as never);
  }
  const totals = await recalculateCart(cart);
  await cart.save();
  return { cart, totals };
}

async function submit(body: Record<string, unknown> = {}) {
  const response = await checkout(
    new Request("http://localhost/api/v1/checkout", {
      method: "POST",
      body: JSON.stringify({ shippingAddress: address, paymentMethod: "cash", ...body }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

beforeAll(async () => {
  await connectToDatabase();
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Order.deleteMany({ customer: { $in: userIds } });
    await Cart.deleteMany({ user: { $in: userIds } });
    await AmazingOffer.deleteMany({ productId: { $in: productIds } });
    await Product.deleteMany({ _id: { $in: productIds } });
    await User.deleteMany({ _id: { $in: userIds } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: قیمت شگفت‌انگیز در سفارش مشتری (FIX-005)", () => {
  async function makeOffer(product: InstanceType<typeof Product>, startsInMs: number, endsInMs: number) {
    await AmazingOffer.create({
      productId: product._id,
      variantId: product.variants[0]._id,
      discountType: "percent",
      discountValue: 30,
      startAt: new Date(Date.now() + startsInMs),
      endAt: new Date(Date.now() + endsInMs),
      isActive: true,
    });
  }

  it("مبلغ سفارش همان مبلغ سبد است", async () => {
    await loginNewCustomer();
    const product = await makeProduct(1_000_000);
    await makeOffer(product, -60_000, 3_600_000);
    const { cart } = await fillCart([{ product, quantity: 2 }]);
    expect(cart.cartTotal).toBe(1_400_000);

    const { status } = await submit();
    expect(status).toBe(201);
    const order = await Order.findOne({ customer: session.userId }).lean();
    expect(order!.items[0].unitPrice).toBe(700_000);
    expect(order!.subtotal).toBe(1_400_000);
  });

  it("پیشنهاد تمام‌شده قیمت سفارش را کم نمی‌کند", async () => {
    await loginNewCustomer();
    const product = await makeProduct(1_000_000);
    await makeOffer(product, -7_200_000, -3_600_000);
    await fillCart([{ product, quantity: 1 }]);

    await submit();
    const order = await Order.findOne({ customer: session.userId }).lean();
    expect(order!.subtotal).toBe(1_000_000);
  });
});

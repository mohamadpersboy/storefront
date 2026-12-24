import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async () => ({
    user: { id: session.userId, _id: session.userId, role: "super_admin" },
    response: null,
  }),
}));

import { GET as readOrder } from "@/app/api/v1/orders/[id]/route";
import { POST as receive } from "@/app/api/v1/orders/[id]/payments/route";
import type { OrderStatus } from "@/lib/constants/order-status";
import { connectToDatabase } from "@/lib/db/connect";
import { ActivityLog } from "@/models/ActivityLog";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";

const orders: mongoose.Types.ObjectId[] = [];

async function seed(status: OrderStatus = "confirmed") {
  const order = await Order.create({
    orderNumber: 700_000_000 + Math.floor(Math.random() * 99_999_999),
    customer: session.userId,
    items: [{ product: new mongoose.Types.ObjectId(), variantId: new mongoose.Types.ObjectId(), title: "t", unit: "u", unitPrice: 1000, quantity: 1, lineTotal: 1000 }],
    shippingAddress: { recipientName: "ت", phoneNumber: "09120000000", province: "ت", city: "ت", addressLine: "آدرس", postalCode: "1234567890" },
    subtotal: 1000, shippingCost: 0, totalAmount: 1000, paymentMethod: "online",
    // همان مقداری که ساخت سفارش آنلاین واقعاً ذخیره می‌کند.
    prepaymentPercent: 100, prepaymentAmount: 1000, remainingAmount: 0, status,
    statusHistory: [{ status, changedAt: new Date(), changedBy: session.userId, note: "" }],
  });
  orders.push(order._id);
  const params = { params: Promise.resolve({ id: String(order._id) }) };
  const payOnline = (amount: number, walletAmount = 0) =>
    Payment.create({ order: order._id, provider: "zarinpal", status: "paid", authority: randomUUID(), description: "x", initiatedBy: session.userId, amount, walletAmount });
  const read = async () => (await (await readOrder(new Request("http://t"), params)).json()).data;
  const cash = async (amount: number) => {
    const res = await receive(
      new Request("http://t", { method: "POST", body: JSON.stringify({ method: "cash", amount }) }),
      params,
    );
    return { status: res.status, body: await res.json() };
  };
  return { order, payOnline, read, cash };
}

beforeAll(async () => {
  await connectToDatabase();
  session.userId = String(new mongoose.Types.ObjectId());
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Payment.deleteMany({ order: { $in: orders } });
    await Order.deleteMany({ _id: { $in: orders } });
    await ActivityLog.deleteMany({ actor: session.userId });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: پول رسیده و دریافت وجه در پنل (FIX-006)", () => {
  it("سفارش آنلاین پرداخت‌شده تسویه است و دریافت دوباره رد می‌شود", async () => {
    const s = await seed();
    await s.payOnline(700, 300);
    expect(await s.read()).toMatchObject({ paidAmount: 1000, remainingAmount: 0 });
    expect((await s.cash(1)).status).toBe(409);
    expect(await Payment.countDocuments({ order: s.order._id })).toBe(1);
  });

  it("سفارش آنلاین پرداخت‌نشده کل مبلغ را بدهکار نشان می‌دهد", async () => {
    const s = await seed();
    expect(await s.read()).toMatchObject({ paidAmount: 0, remainingAmount: 1000 });
    expect((await s.cash(1001)).status).toBe(409);
    expect((await s.cash(400)).status).toBe(201);
    expect(await s.read()).toMatchObject({ paidAmount: 400, remainingAmount: 600 });
    expect((await s.cash(601)).status).toBe(409);
    expect((await s.cash(600)).status).toBe(201);
    expect(await s.read()).toMatchObject({ paidAmount: 1000, remainingAmount: 0 });
  });

  it("برای سفارش لغو یا مرجوع‌شده چیزی ثبت نمی‌شود", async () => {
    for (const status of ["cancelled", "returned"] as const) {
      const s = await seed(status);
      expect((await s.cash(100)).status).toBe(409);
      expect(await Payment.countDocuments({ order: s.order._id })).toBe(0);
    }
  });
});

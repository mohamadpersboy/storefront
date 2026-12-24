import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

// فقط درگاه Mock است؛ پایگاه داده واقعی (Replica Set) است.
vi.mock("@/lib/payment/zarinpal", async (orig) => {
  const actual = await orig<typeof import("@/lib/payment/zarinpal")>();
  return { ...actual, verifyZarinpalPayment: vi.fn(), requestZarinpalPayment: vi.fn() };
});

import type { OrderStatus } from "@/lib/constants/order-status";
import { connectToDatabase } from "@/lib/db/connect";
import { verifyZarinpalPayment } from "@/lib/payment/zarinpal";
import { changeOrderStatus } from "@/lib/orders/change-order-status";
import { initiateOrderPayment } from "@/lib/payment/initiate-order-payment";
import { processGatewayCallback } from "@/lib/payment/process-gateway-callback";
import { getMyReviewState } from "@/lib/reviews/my-review";
import { Notification } from "@/models/Notification";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { Product } from "@/models/Product";
import { User } from "@/models/User";
import { Wallet } from "@/models/Wallet";
import { WalletTransaction } from "@/models/WalletTransaction";

const verify = vi.mocked(verifyZarinpalPayment);
const users: mongoose.Types.ObjectId[] = [];
const orders: mongoose.Types.ObjectId[] = [];
const products: mongoose.Types.ObjectId[] = [];
let seq = 0;

const auth = () => `ITC${Date.now()}${seq++}`.padEnd(36, "0");

async function seed(status: OrderStatus = "confirmed") {
  const user = await User.create({ phoneNumber: `0992${String(Date.now()).slice(-4)}${String(seq++).padStart(3, "0")}` });
  users.push(user._id);
  const product = await Product.create({
    title: "فرش تست",
    slug: `itest-cancel-${Date.now()}-${seq++}`,
    category: new mongoose.Types.ObjectId(),
    status: "published",
    variants: [{ unit: "تخته", price: 1000, stock: 1, isActive: true }],
  });
  products.push(product._id);
  const order = await Order.create({
    orderNumber: 800_000_000 + Math.floor(Math.random() * 99_999_999),
    customer: user._id,
    items: [{ product: product._id, variantId: product.variants[0]!._id, title: "t", unit: "u", unitPrice: 500, quantity: 2, lineTotal: 1000 }],
    shippingAddress: { recipientName: "ت", phoneNumber: "09120000000", province: "ت", city: "ت", addressLine: "آدرس", postalCode: "1234567890" },
    subtotal: 1000, shippingCost: 0, totalAmount: 1000, paymentMethod: "online",
    prepaymentPercent: 100, prepaymentAmount: 1000, remainingAmount: 0, status,
    statusHistory: [{ status, changedAt: new Date(), changedBy: user._id, note: "" }],
  });
  orders.push(order._id);
  const pay = (o: Record<string, unknown>) =>
    Payment.create({ order: order._id, provider: "zarinpal", status: "paid", authority: auth(), description: "x", initiatedBy: user._id, amount: 0, ...o });
  const cancel = (nextStatus: "cancelled" | "returned" | "delivered" = "cancelled") =>
    changeOrderStatus({ orderId: String(order._id), nextStatus, note: "", actorId: String(user._id) });
  const balance = async () => (await Wallet.findOne({ user: user._id }).lean<{ balance: number } | null>())?.balance ?? 0;
  const stock = async () => (await Product.findById(product._id).lean())!.variants[0]!.stock;
  return { user, order, product, pay, cancel, balance, stock };
}

beforeAll(async () => {
  await connectToDatabase();
  await Promise.all([Wallet.syncIndexes(), WalletTransaction.syncIndexes(), Payment.syncIndexes()]);
});
beforeEach(() => verify.mockReset());
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Payment.deleteMany({ order: { $in: orders } });
    await Order.deleteMany({ _id: { $in: orders } });
    await Product.collection.deleteMany({ _id: { $in: products } });
    await Notification.deleteMany({ user: { $in: users } });
    await WalletTransaction.deleteMany({ user: { $in: users } });
    await Wallet.deleteMany({ user: { $in: users } });
    await User.collection.deleteMany({ _id: { $in: users } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: لغو سفارش و بازگشت وجه", () => {
  it("مشتری بدون کیف پول: مبلغ آنلاین + سهم کیف پول برمی‌گردد، موجودی کالا هم", async () => {
    const s = await seed();
    const p = await s.pay({ amount: 700, walletAmount: 300 });
    expect(await s.cancel()).toMatchObject({ ok: true, refundedAmount: 1000 });
    expect(await s.balance()).toBe(1000);
    expect(await s.stock()).toBe(3);
    expect((await Payment.findById(p._id).lean())!.status).toBe("refunded");
    expect((await Order.findById(s.order._id).lean())!.statusHistory).toHaveLength(2);
  });

  it("۸ لغو هم‌زمان: یک موفق، یک بازگشت پول، یک بازگشت موجودی", async () => {
    const s = await seed();
    await s.pay({ amount: 1000 });
    const results = await Promise.all(Array.from({ length: 8 }, () => s.cancel()));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await s.balance()).toBe(1000);
    expect(await s.stock()).toBe(3);
    expect(await WalletTransaction.countDocuments({ user: s.user._id })).toBe(1);
  });

  it("پرداخت دستی و سفارش پرداخت‌نشده: پولی برنمی‌گردد", async () => {
    const s = await seed();
    const p = await s.pay({ amount: 1000, provider: "manual", method: "cash" });
    expect(await s.cancel()).toMatchObject({ ok: true, refundedAmount: 0 });
    expect(await s.balance()).toBe(0);
    expect((await Payment.findById(p._id).lean())!.status).toBe("paid");
  });

  it("مرجوعی: موجودی برمی‌گردد، پول خودکار نه", async () => {
    const s = await seed("shipped");
    await s.pay({ amount: 1000 });
    expect(await s.cancel("returned")).toMatchObject({ ok: true, refundedAmount: 0 });
    expect(await s.balance()).toBe(0);
    expect(await s.stock()).toBe(3);
  });

  it("پرداخت نیمه‌کاره: سهم کیف پول برمی‌گردد؛ رکورد بررسی دستی دست نمی‌خورد", async () => {
    const s = await seed();
    const open = await s.pay({ amount: 600, walletAmount: 400, status: "pending" });
    const flagged = await s.pay({ amount: 900, walletAmount: 100, status: "pending", needsManualReview: true });
    expect(await s.cancel()).toMatchObject({ ok: true, refundedAmount: 400 });
    expect(await s.balance()).toBe(400);
    expect((await Payment.findById(open._id).lean())!.status).toBe("cancelled");
    expect((await Payment.findById(flagged._id).lean())!.status).toBe("pending");
  });

  it("پرداختی که بعد از لغو تأیید شود به کیف پول می‌رود و Callback دوباره اثری ندارد", async () => {
    const s = await seed();
    const p = await s.pay({ amount: 1000, status: "pending" });
    await s.cancel();
    expect(await s.balance()).toBe(0);
    verify.mockResolvedValue({ success: true, refId: 1, cardPan: null } as never);
    await processGatewayCallback({ authority: p.authority });
    await processGatewayCallback({ authority: p.authority });
    expect(await s.balance()).toBe(1000);
  });

  it("لغو هم‌زمان با تأیید درگاه: پول در هر ترتیبی دقیقاً یک بار برمی‌گردد", async () => {
    for (let i = 0; i < 12; i += 1) {
      const s = await seed();
      const p = await s.pay({ amount: 1000, status: "pending" });
      verify.mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, i));
        return { success: true, refId: 1, cardPan: null } as never;
      });
      await Promise.all([s.cancel(), processGatewayCallback({ authority: p.authority })]);
      expect(await s.balance()).toBe(1000);
    }
  });

  it("سفارش لغوشده دیگر قابل پرداخت نیست", async () => {
    const s = await seed();
    await s.cancel();
    await expect(
      initiateOrderPayment({ orderId: String(s.order._id), initiatedByUserId: String(s.user._id), useWallet: true }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("افزودن عکس به نظر فقط بعد از «تحویل شده» باز می‌شود", async () => {
    const s = await seed("shipped");
    const state = () => getMyReviewState(String(s.user._id), String(s.product._id));
    expect(await state()).toMatchObject({ canReview: true, canAddImages: false });
    await s.cancel("delivered");
    expect(await state()).toMatchObject({ canReview: true, canAddImages: true });
  });
});

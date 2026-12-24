import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import type { OrderStatus } from "@/lib/constants/order-status";
import { getDashboardOverview } from "@/lib/dashboard/overview";
import { connectToDatabase } from "@/lib/db/connect";
import { AmazingOffer } from "@/models/AmazingOffer";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { Product } from "@/models/Product";
import { User } from "@/models/User";
import { WalletTopup } from "@/models/WalletTopup";

/**
 * FIX-002: عددهای صفحه اول پنل روی MongoDB واقعی.
 * «اکنون» ساختگی در گذشته دور است تا داده فایل‌های دیگر وارد جمع نشود:
 * ۱۵ دی ۱۳۸۰، ساعت ۱۲ ظهر تهران.
 */
const NOW = new Date("2002-01-05T08:30:00Z");
const at = (iso: string) => new Date(iso);
const TODAY = at("2002-01-05T06:00:00Z");
const users: mongoose.Types.ObjectId[] = [];
const orders: mongoose.Types.ObjectId[] = [];
const products: mongoose.Types.ObjectId[] = [];
let seq = 0;

async function makeUser() {
  const user = await User.create({ fullName: "مشتری تست", phoneNumber: `0993${String(Date.now()).slice(-4)}${String(seq++).padStart(3, "0")}` });
  users.push(user._id);
  return user;
}

async function makeProduct(title: string, over: Record<string, unknown> = {}) {
  const product = await Product.create({
    title, slug: `itest-dash-${Date.now()}-${seq++}`, category: new mongoose.Types.ObjectId(), status: "published",
    variants: [{ unit: "تخته", price: 1000, stock: 5, isActive: true }], ...over,
  });
  products.push(product._id);
  return product;
}

type Line = { product: { _id: mongoose.Types.ObjectId; title: string }; quantity: number; unitPrice: number };

async function makeOrder(o: { lines: Line[]; status?: OrderStatus; shippingCost?: number; discount?: number; createdAt?: Date }) {
  const subtotal = o.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
  const totalAmount = subtotal + (o.shippingCost ?? 0) - (o.discount ?? 0);
  const order = await Order.create({
    orderNumber: 700_000_000 + Math.floor(Math.random() * 99_999_999), customer: users[0],
    items: o.lines.map((l) => ({ product: l.product._id, variantId: new mongoose.Types.ObjectId(), title: l.product.title, unit: "تخته", unitPrice: l.unitPrice, quantity: l.quantity, lineTotal: l.quantity * l.unitPrice })),
    shippingAddress: { recipientName: "ت", phoneNumber: "09120000000", province: "ت", city: "ت", addressLine: "آدرس", postalCode: "1234567890" },
    subtotal, shippingCost: o.shippingCost ?? 0, totalAmount, paymentMethod: "online", prepaymentPercent: 100,
    prepaymentAmount: totalAmount, remainingAmount: 0, status: o.status ?? "confirmed", statusHistory: [], createdAt: o.createdAt ?? TODAY,
  });
  orders.push(order._id);
  return order;
}

const pay = (order: { _id: mongoose.Types.ObjectId }, o: Record<string, unknown>) =>
  Payment.create({ order: order._id, provider: "zarinpal", status: "paid", authority: `ITD${Date.now()}${seq++}`.padEnd(36, "0"), description: "x", initiatedBy: users[0], amount: 0, paidAt: TODAY, ...o });

async function cleanup() {
  await Payment.deleteMany({ order: { $in: orders } });
  await Order.deleteMany({ _id: { $in: orders } });
  await Product.collection.deleteMany({ _id: { $in: products } });
  await AmazingOffer.deleteMany({ productId: { $in: products } });
  await WalletTopup.deleteMany({ user: { $in: users } });
  await User.collection.deleteMany({ _id: { $in: users } });
}

beforeAll(async () => {
  await connectToDatabase();
  await makeUser();
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) await cleanup();
  await mongoose.disconnect();
});

describe("Mongo واقعی: صفحه اول پنل", () => {
  it("بدون داده: صفر، هفت روز صفر و فهرست خالی؛ نه عدد ساختگی", async () => {
    const o = await getDashboardOverview(NOW);
    expect([o.todaySales, o.monthSales]).toEqual([0, 0]);
    expect(o.salesTrend).toHaveLength(7);
    expect(o.salesTrend.every((d) => d.value === 0)).toBe(true);
    expect(o.topProducts).toEqual([]);
    expect(o.orderStatusCounts).toHaveLength(8);
  });

  it("فروش فقط پول دریافت‌شده است و هیچ پولی دو بار حساب نمی‌شود", async () => {
    const a = await makeProduct("فرش الف");
    const b = await makeProduct("فرش ب");
    const c = await makeProduct("فرش پ");

    // درگاه + کیف پول، با ارسال ۱۰۰ و تخفیف ۲۰۰: کالا ۲۰۰۰ ← دریافتی ۱۹۰۰
    const mixed = await makeOrder({ lines: [{ product: a, quantity: 1, unitPrice: 1500 }, { product: b, quantity: 5, unitPrice: 100 }], shippingCost: 100, discount: 200 });
    await pay(mixed, { amount: 1200, walletAmount: 700 });
    // کامل از کیف پول
    const wallet = await makeOrder({ lines: [{ product: a, quantity: 1, unitPrice: 300 }] });
    await pay(wallet, { amount: 0, walletAmount: 300 });
    // بیعانه: فقط ۴۰۰ از ۴۰۰۰ رسیده
    const deposit = await makeOrder({ lines: [{ product: a, quantity: 2, unitPrice: 2000 }] });
    await pay(deposit, { amount: 400, provider: "manual", method: "cash" });
    // پرداخت‌نشده، ناموفق، در جریان، برگشت‌خورده، چک عودتی، لغو
    const unpaid = await makeOrder({ lines: [{ product: c, quantity: 9, unitPrice: 1000 }], status: "pending" });
    await pay(unpaid, { amount: 9000, status: "pending", paidAt: null });
    await pay(unpaid, { amount: 9000, status: "failed", paidAt: null });
    const cancelled = await makeOrder({ lines: [{ product: c, quantity: 9, unitPrice: 1000 }], status: "cancelled" });
    await pay(cancelled, { amount: 5000, walletAmount: 4000, status: "refunded" });
    await pay(deposit, { amount: 3600, provider: "manual", method: "check", status: "returned" });
    // شارژ کیف پول فروش نیست
    await WalletTopup.create({ user: users[0], amount: 50_000, status: "paid", description: "شارژ", authority: `ITW${Date.now()}`.padEnd(36, "0"), paidAt: TODAY });

    const o = await getDashboardOverview(NOW);
    expect(o.todaySales).toBe(1900 + 300 + 400);
    expect(o.monthSales).toBe(2600);
    expect(o.salesTrend.at(-1)!.value).toBe(2600);

    // پرفروش‌ها: تعداد، و سهم هر کالا از پول رسیده بدون هزینه ارسال
    expect(o.topProducts.map((p) => [p.title, p.sold, p.revenue])).toEqual([
      ["فرش ب", 5, 450],
      ["فرش الف", 4, 1350 + 300 + 400],
    ]);
  });

  it("مرز امروز و ماه شمسی به وقت تهران است", async () => {
    const before = await getDashboardOverview(NOW);
    const p = await makeProduct("فرش مرز");
    const order = await makeOrder({ lines: [{ product: p, quantity: 1, unitPrice: 1 }], status: "cancelled" });
    await pay(order, { amount: 1, paidAt: at("2002-01-04T20:30:00.000Z") }); // ۰۰:۰۰ امروز
    await pay(order, { amount: 10, paidAt: at("2002-01-04T20:29:59.999Z") }); // آخرین لحظه دیروز
    await pay(order, { amount: 100, paidAt: at("2001-12-21T20:30:00.000Z") }); // اولین لحظه دی
    await pay(order, { amount: 1000, paidAt: at("2001-12-21T20:29:59.999Z") }); // آخرین لحظه آذر
    await pay(order, { amount: 10_000, paidAt: at("2002-01-05T09:00:00.000Z") }); // بعد از «اکنون»
    const after = await getDashboardOverview(NOW);
    expect(after.todaySales - before.todaySales).toBe(1);
    expect(after.monthSales - before.monthSales).toBe(111);
    expect(after.salesTrend.at(-2)!.value - before.salesTrend.at(-2)!.value).toBe(10);
  });

  it("در روزهای اول ماه، نمودار هفتگی روزهای ماه قبل را هم دارد ولی فروش ماه نه", async () => {
    const o = await getDashboardOverview(at("2001-12-22T08:30:00Z"));
    expect(o.monthSales).toBe(100);
    expect(o.salesTrend.map((d) => d.value)).toEqual([0, 0, 0, 0, 0, 1000, 100]);
  });

  it("شمارنده‌ها: محصول حذف‌شده، ناموجود، مشتری حذف‌شده و پیشنهاد فعال", async () => {
    const before = await getDashboardOverview(NOW);
    const variant = (o: Record<string, unknown>) => ({ unit: "تخته", price: 1000, stock: 0, isActive: true, ...o });
    const live = await makeProduct("موجود", { variants: [variant({}), variant({ stock: 2 })] });
    await makeProduct("ناموجود", { variants: [variant({}), variant({ stock: 3, isActive: false })] });
    await makeProduct("پیش‌نویس ناموجود", { status: "draft", variants: [variant({})] });
    await makeProduct("حذف‌شده", { deletedAt: new Date(), variants: [variant({})] });
    const gone = await makeUser();
    await User.collection.updateOne({ _id: gone._id }, { $set: { deletedAt: new Date() } });
    await makeUser();
    const offer = { productId: live._id, variantId: live.variants[0]!._id, discountType: "percent" as const, discountValue: 10 };
    await AmazingOffer.create([
      { ...offer, startAt: at("2002-01-01T00:00:00Z"), endAt: at("2002-01-10T00:00:00Z"), isActive: true },
      { ...offer, startAt: at("2002-01-01T00:00:00Z"), endAt: at("2002-01-10T00:00:00Z"), isActive: false },
      { ...offer, startAt: at("2002-01-01T00:00:00Z"), endAt: at("2002-01-02T00:00:00Z"), isActive: true },
    ]);
    const after = await getDashboardOverview(NOW);
    expect(after.productsCount - before.productsCount).toBe(3);
    expect(after.outOfStockProducts - before.outOfStockProducts).toBe(1);
    expect(after.customersCount - before.customersCount).toBe(1);
    expect(after.activeAmazingOffers - before.activeAmazingOffers).toBe(1);
  });

  it("سفارش‌های اخیر: جدیدترین اول، با تاریخ تهران و تعداد واقعی", async () => {
    const p = await makeProduct("فرش اخیر");
    const before = await getDashboardOverview(NOW);
    const order = await makeOrder({ lines: [{ product: p, quantity: 3, unitPrice: 10 }], status: "pending", createdAt: at("2090-01-01T20:35:00Z") });
    const o = await getDashboardOverview(NOW);
    expect(o.recentOrders.length).toBeLessThanOrEqual(5);
    expect(o.recentOrders[0]).toMatchObject({ id: String(order._id), orderNumber: order.orderNumber, itemsCount: 3, total: 30, status: "pending" });
    expect(o.recentOrders[0]!.customerName).toContain("مشتری تست");
    expect(o.recentOrders[0]!.createdAt).toContain("۰۰:۰۵");
    expect(o.pendingOrders - before.pendingOrders).toBe(1);
    expect(o.ordersCount - before.ordersCount).toBe(1);
  });
});

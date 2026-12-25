import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import type { UserDocument } from "@/models/User";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import { POST as postActivity } from "@/app/api/v1/products/activity/route";
import { POST as postCartItem } from "@/app/api/v1/cart/items/route";
import type { OrderStatus } from "@/lib/constants/order-status";
import { connectToDatabase } from "@/lib/db/connect";
import { recordProductStat } from "@/lib/product-stats/record";
import { getProductStatsReport, UNKNOWN_SIZE_ID } from "@/lib/product-stats/report";
import { Cart } from "@/models/Cart";
import { Color } from "@/models/Color";
import { Favorite } from "@/models/Favorite";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { Product, type IProduct } from "@/models/Product";
import { ProductDailyStat } from "@/models/ProductDailyStat";
import { User } from "@/models/User";

/** FIX-024 روی MongoDB واقعی. «اکنون» ساختگی: ۱۰ مه ۲۰۰۳، ظهر تهران. */
const NOW = new Date("2003-05-10T08:30:00Z");
const at = (iso: string) => new Date(iso);
type Doc = mongoose.HydratedDocument<IProduct>;
const products: mongoose.Types.ObjectId[] = [];
const orders: mongoose.Types.ObjectId[] = [];
const users: UserDocument[] = [];
const oid = () => new mongoose.Types.ObjectId();
let seq = 0;

async function makeUser(role: "customer" | "staff") {
  const user = await User.create({ phoneNumber: `0994${String(Date.now()).slice(-4)}${String(seq++).padStart(3, "0")}`, role });
  users.push(user as UserDocument);
  return user as UserDocument;
}

async function makeProduct(title: string, over: Record<string, unknown> = {}): Promise<Doc> {
  const product = await Product.create({
    title, slug: `itest-stats-${Date.now()}-${seq++}`, category: oid(), status: "published",
    variants: [
      { unit: "۱۲ متری", price: 1000, stock: 50, isActive: true, attributes: [{ name: "شانه", value: "۷۰۰" }] },
      { unit: "۶ متری", price: 500, stock: 0, isActive: true },
    ],
    ...over,
  });
  products.push(product._id);
  return product;
}

type Line = { product: Doc; variantId?: mongoose.Types.ObjectId; unit?: string; colorName?: string; attributes?: object[]; quantity: number };
async function makeOrder(lines: Line[], status: OrderStatus = "confirmed") {
  const order = await Order.create({
    orderNumber: 800_000_000 + Math.floor(Math.random() * 99_999_999), customer: users[0]!._id,
    items: lines.map((l) => ({ product: l.product._id, variantId: l.variantId ?? l.product.variants[0]!._id, title: l.product.title, unit: l.unit ?? "۱۲ متری", colorName: l.colorName ?? null, attributes: l.attributes ?? [], unitPrice: 1, quantity: l.quantity, lineTotal: l.quantity })),
    shippingAddress: { recipientName: "ت", phoneNumber: "09120000000", province: "ت", city: "ت", addressLine: "آدرس", postalCode: "1234567890" },
    subtotal: 1, shippingCost: 0, totalAmount: 1, paymentMethod: "online", prepaymentPercent: 100, prepaymentAmount: 1, remainingAmount: 0, status, statusHistory: [],
  });
  orders.push(order._id);
  return order;
}
const pay = (order: { _id: mongoose.Types.ObjectId }, paidAt: Date | null, status: "paid" | "pending" = "paid") =>
  Payment.create({ order: order._id, provider: "zarinpal", status, authority: `ITS${Date.now()}${seq++}`.padEnd(36, "0"), description: "x", initiatedBy: users[0]!._id, amount: 1, paidAt });

const rowOf = async (product: Doc, days: 7 | 14 | 30 = 14, now = NOW) =>
  (await getProductStatsReport(days, now)).products.find((p) => p.id === String(product._id))!;
const counts = (r: { views: number; favorites: number; cartAdds: number; purchases: number }) => [r.views, r.favorites, r.cartAdds, r.purchases];

const PHONE = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
const post = (body: unknown, userAgent = PHONE) =>
  new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": userAgent }, body: JSON.stringify(body) });
const stored = async (product: Doc) =>
  (await ProductDailyStat.find({ product: product._id }).lean()).map((s) => [s.variant ? String(s.variant) : null, s.views, s.favorites, s.cartAdds]);

beforeAll(async () => {
  await connectToDatabase();
  await ProductDailyStat.deleteMany({});
  await makeUser("customer");
  await makeUser("staff");
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    const userIds = users.map((u) => u._id);
    await ProductDailyStat.deleteMany({ product: { $in: products } });
    await Favorite.deleteMany({ product: { $in: products } });
    await Cart.deleteMany({ user: { $in: userIds } });
    await Payment.deleteMany({ order: { $in: orders } });
    await Order.deleteMany({ _id: { $in: orders } });
    await Product.collection.deleteMany({ _id: { $in: products } });
    await User.collection.deleteMany({ _id: { $in: userIds } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: ثبت آمار", () => {
  it("بیست بازدید هم‌زمان یک ردیف با عدد ۲۰ می‌سازد", async () => {
    const p = await makeProduct("هم‌زمان");
    await Promise.all(Array.from({ length: 20 }, () => recordProductStat({ productId: p._id, variantId: null, field: "views", now: NOW })));
    expect(await stored(p)).toEqual([[null, 20, undefined, undefined]]);
  });

  it("مهمان و مشتری شمرده می‌شوند؛ کارمند، خزنده، اندازه اشتباه و محصول منتشرنشده نه", async () => {
    const p = await makeProduct("مسیر ثبت");
    const draft = await makeProduct("پیش‌نویس", { status: "draft" });
    const productId = String(p._id);
    const size = String(p.variants[0]!._id);

    session.user = null;
    expect(await (await postActivity(post({ event: "view", productId }))).json()).toMatchObject({ data: { recorded: true } });
    await postActivity(post({ event: "select", productId, variantId: size }));
    session.user = users[0];
    await postActivity(post({ event: "favorite", productId, variantId: size }));
    const before = await stored(p);
    expect(before.sort()).toEqual([[null, 1, undefined, undefined], [size, 1, 1, undefined]].sort());

    expect(await (await postActivity(post({ event: "view", productId }, "Googlebot/2.1"))).json()).toMatchObject({ data: { recorded: false } });
    session.user = users[1];
    expect(await (await postActivity(post({ event: "view", productId }))).json()).toMatchObject({ data: { recorded: false } });
    session.user = null;
    expect((await postActivity(post({ event: "select", productId, variantId: String(oid()) }))).status).toBe(404);
    expect((await postActivity(post({ event: "view", productId: String(draft._id) }))).status).toBe(404);
    expect((await postActivity(post({ event: "view" }))).status).toBe(422);
    expect((await stored(p)).sort()).toEqual(before.sort());
  });

  it("افزودن به سبد یک بار شمرده می‌شود، نه به تعداد کالا؛ کارمند شمرده نمی‌شود", async () => {
    const p = await makeProduct("سبد");
    const size = String(p.variants[0]!._id);
    const body = { productId: String(p._id), variantId: size, quantity: 3 };
    session.user = users[0];
    expect((await postCartItem(post(body))).status).toBe(200);
    expect((await postCartItem(post({ ...body, quantity: 999 }))).status).toBe(409);
    session.user = users[1];
    expect((await postCartItem(post(body))).status).toBe(200);
    expect(await stored(p)).toEqual([[size, undefined, undefined, 1]]);
  });

  it("خراب شدن آمار جلوی افزودن به سبد را نمی‌گیرد", async () => {
    const p = await makeProduct("سبد بدون آمار");
    session.user = users[0];
    const spy = vi.spyOn(ProductDailyStat, "updateOne").mockImplementation(() => { throw new Error("db"); });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await postCartItem(post({ productId: String(p._id), variantId: String(p.variants[0]!._id), quantity: 1 }));
    spy.mockRestore();
    log.mockRestore();
    expect(response.status).toBe(200);
  });
});

describe("Mongo واقعی: گزارش", () => {
  it("بازه، اندازه و اندازه حذف‌شده را درست جدا می‌کند", async () => {
    const p = await makeProduct("گزارش");
    const [big, small] = p.variants.map((v) => v._id);
    const rec = (variantId: mongoose.Types.ObjectId | null, field: "views" | "favorites" | "cartAdds", iso: string) =>
      recordProductStat({ productId: p._id, variantId, field, now: at(iso) });
    await rec(null, "views", "2003-05-10T06:00:00Z");
    await rec(null, "views", "2003-04-26T19:30:00Z"); // اولین لحظه روز چهاردهم (ساعت تابستانی ۲۰۰۳)
    await rec(null, "views", "2003-04-26T19:29:59Z"); // یک ثانیه قبل از بازه
    await rec(big!, "views", "2003-05-09T06:00:00Z");
    await rec(small!, "cartAdds", "2003-05-09T06:00:00Z");
    await rec(oid(), "favorites", "2003-05-09T06:00:00Z");

    const row = await rowOf(p);
    // انتخاب اندازه به بازدید محصول اضافه نمی‌شود.
    expect(counts(row)).toEqual([2, 1, 1, 0]);
    expect(row.sizes.map((s) => [s.label, s.stock, ...counts(s)])).toEqual([
      ["۱۲ متری", 50, 1, 0, 0, 0],
      ["۶ متری", 0, 0, 0, 1, 0],
      ["اندازه حذف‌شده یا نامشخص", null, 0, 1, 0, 0],
    ]);
    expect(row.stock).toBe(50);
    expect((await rowOf(p, 7)).views).toBe(1);
    expect((await rowOf(p, 30)).views).toBe(3);
  });

  it("خرید: فقط پرداخت‌شده، هر سفارش یک بار در روز اولین پرداخت، بدون لغو و مرجوعی", async () => {
    const p = await makeProduct("خرید");
    const day = at("2003-05-08T08:00:00Z");
    const twice = await makeOrder([{ product: p, quantity: 2 }]);
    await pay(twice, day);
    await pay(twice, at("2003-05-09T08:00:00Z"));
    const early = await makeOrder([{ product: p, quantity: 10 }]); // پرداخت اول قبل از بازه است
    await pay(early, at("2003-04-01T08:00:00Z"));
    await pay(early, day);
    await pay(await makeOrder([{ product: p, quantity: 20 }], "cancelled"), day);
    await pay(await makeOrder([{ product: p, quantity: 40 }], "returned"), day);
    await pay(await makeOrder([{ product: p, quantity: 80 }], "pending"), null, "pending");
    await makeOrder([{ product: p, quantity: 160 }]);

    const row = await rowOf(p);
    expect(row.purchases).toBe(2);
    expect(row.sizes[0]!.purchases).toBe(2);
  });

  it("شناسه قدیمی اندازه با مشخصات سفارش پیدا می‌شود و مورد مبهم حدس زده نمی‌شود", async () => {
    const color = await Color.create({ name: `رنگ تست ${Date.now()}`, hexCode: "#AABBCC" });
    const attributes = [{ name: "شانه", value: "۷۰۰" }];
    const p = await makeProduct("شناسه قدیمی", {
      variants: [
        { unit: "۱۲ متری", price: 1, stock: 1, colorId: color._id, attributes },
        { unit: "۶ متری", price: 1, stock: 1 },
        { unit: "۶ متری", price: 2, stock: 1 },
      ],
    });
    const order = await makeOrder([
      { product: p, variantId: oid(), colorName: color.name, attributes, quantity: 1 },
      { product: p, variantId: oid(), attributes, quantity: 2 }, // بدون رنگ
      { product: p, variantId: oid(), unit: "۶ متری", quantity: 4 }, // دو اندازه یکسان
    ]);
    await pay(order, at("2003-05-08T08:00:00Z"));
    const row = await rowOf(p);
    await Color.deleteOne({ _id: color._id });
    expect(row.purchases).toBe(7);
    expect(row.sizes.map((s) => [s.id === UNKNOWN_SIZE_ID, s.purchases])).toEqual([[false, 1], [false, 0], [false, 0], [true, 6]]);
  });

  it("علاقه‌مندی قبل از شروع ثبت، بدون اندازه و بدون کارمند حساب می‌شود و بعد از آن تکرار نمی‌شود", async () => {
    const p = await makeProduct("علاقه‌مندی");
    await ProductDailyStat.collection.updateMany({}, { $max: { createdAt: at("2003-05-05T00:00:00Z") } });
    const add = (user: UserDocument, product: Doc, iso: string) => Favorite.collection.insertOne({ user: user._id, product: product._id, createdAt: at(iso) } as never);
    await add(users[0]!, p, "2003-05-04T08:00:00Z");
    await add(users[1]!, p, "2003-05-04T08:00:00Z");
    const later = await makeProduct("علاقه‌مندی بعد");
    await add(users[0]!, later, "2003-05-06T08:00:00Z");
    await recordProductStat({ productId: later._id, variantId: later.variants[0]!._id, field: "favorites", now: at("2003-05-06T08:00:00Z") });

    const row = await rowOf(p);
    expect(row.favorites).toBe(1);
    expect(row.sizes.every((s) => s.favorites === 0)).toBe(true);
    expect((await rowOf(later)).favorites).toBe(1);
  });

  it("محصول حذف‌شده فقط اگر در بازه فعالیتی داشته باشد دیده می‌شود", async () => {
    const sold = await makeProduct("حذف‌شده با خرید", { deletedAt: NOW });
    const quiet = await makeProduct("حذف‌شده بی‌فعالیت", { deletedAt: NOW });
    await pay(await makeOrder([{ product: sold, quantity: 1 }]), at("2003-05-08T08:00:00Z"));
    expect((await rowOf(sold)).status).toBe("deleted");
    expect(await rowOf(quiet)).toBeUndefined();
  });
});

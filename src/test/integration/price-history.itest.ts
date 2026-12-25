import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const h = vi.hoisted(() => ({ actorId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async () => ({ user: { _id: h.actorId, id: h.actorId }, response: null }),
}));

import { DELETE as deleteOffer, PATCH as patchOffer } from "@/app/api/v1/amazing-offers/[id]/route";
import { POST as createOffer } from "@/app/api/v1/amazing-offers/route";
import { PATCH as patchProduct } from "@/app/api/v1/products/[id]/route";
import { connectToDatabase } from "@/lib/db/connect";
import { getProductPriceCharts } from "@/lib/price-history/get-product-price-charts";
import { closePriceHistory, readPriceHistory } from "@/lib/price-history/store";
import { ActivityLog } from "@/models/ActivityLog";
import { AmazingOffer } from "@/models/AmazingOffer";
import { PriceHistory } from "@/models/PriceHistory";
import { Product } from "@/models/Product";

const actor = new mongoose.Types.ObjectId();
const products: mongoose.Types.ObjectId[] = [];
const START = Date.UTC(2026, 11, 25, 9);
const HOUR = 3_600_000;
let seq = 0;

const goTo = (hours: number) => vi.setSystemTime(START + hours * HOUR);
const at = (hours: number) => new Date(START + hours * HOUR);

async function seed(status: "published" | "draft" = "published") {
  const product = await Product.create({
    title: "فرش تست",
    slug: `itest-price-history-${process.pid}-${seq++}`,
    category: new mongoose.Types.ObjectId(),
    status,
    variants: [
      { unit: "۶ متری", price: 1000, stock: 5, isActive: true },
      { unit: "۱۲ متری", price: 2000, stock: 5, isActive: true },
    ],
  });
  products.push(product._id);
  return product;
}

const send = (method: string, body: unknown) =>
  new Request("http://test", { method, body: JSON.stringify(body) });
const withId = (id: unknown) => ({ params: Promise.resolve({ id: String(id) }) });

async function savePrice(product: Awaited<ReturnType<typeof seed>>, first: number) {
  const variants = product.variants.map((v, i) => ({
    id: String(v._id),
    unit: v.unit,
    price: i === 0 ? first : v.price,
    stock: v.stock,
  }));
  const res = await patchProduct(send("PATCH", { status: "published", variants }), withId(product._id));
  expect(res.status).toBe(200);
}

/** [ساعت از شروع، قیمت] برای یک اندازه. */
async function history(product: Awaited<ReturnType<typeof seed>>, index = 0) {
  const points = (await readPriceHistory(product._id)).get(String(product.variants[index]!._id))!;
  return points.map((p) => [Math.round((p.at.getTime() - START) / HOUR), p.price]);
}

beforeAll(async () => {
  h.actorId = String(actor);
  await connectToDatabase();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  goTo(0);
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await PriceHistory.deleteMany({ product: { $in: products } });
    await AmazingOffer.deleteMany({ productId: { $in: products } });
    await Product.collection.deleteMany({ _id: { $in: products } });
    await ActivityLog.collection.deleteMany({ actor });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: تاریخچه واقعی قیمت (FIX-022)", () => {
  it("از قیمت امروز شروع می‌شود و باز کردن دوباره صفحه چیزی اضافه نمی‌کند", async () => {
    const product = await seed();
    await Promise.all([1, 2, 3].map(() => readPriceHistory(product._id)));
    goTo(48);
    expect(await history(product)).toEqual([[0, 1000]]);
    expect(await history(product, 1)).toEqual([[0, 2000]]);
    expect(await PriceHistory.countDocuments({ product: product._id })).toBe(2);
  });

  it("تغییر قیمت در پنل فقط برای همان اندازه نقطه تازه می‌گذارد", async () => {
    const product = await seed();
    await history(product);
    goTo(10);
    await savePrice(product, 1300);
    goTo(20);
    await savePrice(product, 1300); // ذخیره بدون تغییر قیمت
    goTo(30);
    await savePrice(product, 900);
    goTo(40);
    expect(await history(product)).toEqual([[0, 1000], [10, 1300], [30, 900]]);
    expect(await history(product, 1)).toEqual([[0, 2000]]);
  });

  it("محصولی که کسی صفحه‌اش را باز نکرده، قیمت قبل از تغییر را گم نمی‌کند", async () => {
    const product = await seed();
    goTo(5);
    await savePrice(product, 1500);
    goTo(6);
    expect(await history(product)).toEqual([[5, 1500]]);
    goTo(9);
    await savePrice(product, 1200);
    expect(await history(product)).toEqual([[5, 1500], [9, 1200]]);
  });

  it("شگفت‌انگیز را در زمان شروع و پایان ثبت می‌کند، حتی بعد از ویرایش و حذف", async () => {
    const product = await seed();
    await history(product);
    goTo(1);
    const res = await createOffer(
      send("POST", {
        productId: String(product._id),
        variantId: String(product.variants[0]!._id),
        discountType: "percent",
        discountValue: 20,
        startAt: at(10),
        endAt: at(20),
      }),
    );
    expect(res.status).toBe(201);
    const offerId = (await res.json()).data.id;

    goTo(5);
    expect(await history(product)).toEqual([[0, 1000]]);
    goTo(15);
    expect(await history(product)).toEqual([[0, 1000], [10, 800]]);

    expect((await patchOffer(send("PATCH", { discountValue: 50 }), withId(offerId))).status).toBe(200);
    goTo(18);
    expect((await deleteOffer(send("DELETE", {}), withId(offerId))).status).toBe(200);
    goTo(30);
    expect(await history(product)).toEqual([[0, 1000], [10, 800], [15, 500], [18, 1000]]);
  });

  it("شگفت‌انگیزی که قبل از ذخیره بعدی تمام شده گم نمی‌شود", async () => {
    const product = await seed();
    await history(product);
    await AmazingOffer.create({
      productId: product._id,
      variantId: product.variants[0]!._id,
      discountType: "fixed",
      discountValue: 300,
      startAt: at(2),
      endAt: at(4),
      isActive: true,
    });
    goTo(100);
    await savePrice(product, 1100);
    expect(await history(product)).toEqual([[0, 1000], [2, 700], [4, 1000], [100, 1100]]);
  });

  it("ثبت هم‌زمان نقطه تکراری یا گم‌شده نمی‌سازد", async () => {
    const product = await seed();
    await history(product);
    goTo(10);
    await savePrice(product, 1300);
    goTo(20);
    await Promise.all([1, 2, 3, 4].map(() => closePriceHistory(product._id)));
    expect(await history(product)).toEqual([[0, 1000], [10, 1300]]);
  });

  it("پیش‌نویس تاریخچه ندارد و خطای خواندن صفحه را خراب نمی‌کند", async () => {
    const product = await seed("draft");
    await closePriceHistory(product._id);
    expect(await PriceHistory.countDocuments({ product: product._id })).toBe(0);

    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getProductPriceCharts("not-an-id")).toEqual({});
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import { DELETE } from "@/app/api/v1/seller-picks/[productId]/route";
import { GET, PATCH, POST } from "@/app/api/v1/seller-picks/route";
import { connectToDatabase } from "@/lib/db/connect";
import { getSellerPickCards } from "@/lib/seller-picks/store";
import { getProductCardsByIds } from "@/lib/storefront/get-favorite-products";
import { getAmazingOfferProductCards } from "@/lib/storefront/homepage-products";
import { ActivityLog } from "@/models/ActivityLog";
import { AmazingOffer } from "@/models/AmazingOffer";
import { Product } from "@/models/Product";
import { SellerPick } from "@/models/SellerPick";
import { User } from "@/models/User";

/** FIX-027 روی MongoDB واقعی. */
const tag = `itest-pick-${Date.now()}`;
const users: mongoose.Types.ObjectId[] = [];
const products: string[] = [];
let admin: unknown;
let customer: unknown;

async function makeProduct(name: string, over: Record<string, unknown> = {}): Promise<string> {
  const product = await Product.create({
    title: name,
    slug: `${tag}-${products.length}`,
    category: new mongoose.Types.ObjectId(),
    status: "published",
    images: [{ url: "https://media.example.invalid/a.webp", publicId: "a" }],
    variants: [{ unit: "۱۲ متری", price: 1000, stock: 1, isActive: true }],
    ...over,
  });
  products.push(product.id);
  return product.id;
}

const request = (body?: unknown) =>
  new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const add = (productId: string) => POST(request({ productId }));
const remove = (productId: string) => DELETE(request(), { params: Promise.resolve({ productId }) });
const panel = async () => (await (await GET()).json()).data as { title: string; hiddenReason: string | null }[];
const panelTitles = async () => (await panel()).map((row) => row.title);
const siteTitles = async (page = 1, limit = 8) =>
  (await getSellerPickCards(page, limit)).items.map((item) => item.product.title);

beforeAll(async () => {
  await connectToDatabase();
  await SellerPick.init();
  const suffix = String(Date.now()).slice(-6);
  const created = await User.create([
    { phoneNumber: `09931${suffix}`, role: "admin" },
    { phoneNumber: `09932${suffix}`, role: "customer" },
  ]);
  users.push(...created.map((user) => user._id));
  [admin, customer] = created;
});

beforeEach(async () => {
  session.user = admin;
  await SellerPick.deleteMany({});
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await SellerPick.deleteMany({});
    await AmazingOffer.deleteMany({ productId: { $in: products } });
    await ActivityLog.collection.deleteMany({ actor: { $in: users } });
    await Product.collection.deleteMany({ slug: { $regex: `^${tag}` } });
    await User.collection.deleteMany({ _id: { $in: users } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: پیشنهاد فروشنده", () => {
  it("محصول تازه اول می‌آید، ترتیب عوض می‌شود و حذف فقط از فهرست است", async () => {
    const [a, b, c] = [await makeProduct("فرش الف"), await makeProduct("فرش ب"), await makeProduct("فرش پ")];
    for (const id of [a, b, c]) expect((await add(id)).status).toBe(201);
    expect(await siteTitles()).toEqual(["فرش پ", "فرش ب", "فرش الف"]);

    expect((await PATCH(request({ productIds: [a, c, b] }))).status).toBe(200);
    expect(await panelTitles()).toEqual(["فرش الف", "فرش پ", "فرش ب"]);
    expect(await siteTitles()).toEqual(["فرش الف", "فرش پ", "فرش ب"]);

    expect((await remove(c)).status).toBe(200);
    expect(await siteTitles()).toEqual(["فرش الف", "فرش ب"]);
    expect(await Product.findById(c)).not.toBeNull();

    await add(c);
    expect(await siteTitles()).toEqual(["فرش پ", "فرش الف", "فرش ب"]);
  });

  it("محصول منتشرنشده یا بدون تصویر در پنل با دلیل می‌ماند ولی در سایت نیست", async () => {
    const ok = await makeProduct("سالم");
    const draft = await makeProduct("پیش‌نویس", { status: "draft" });
    const noImage = await makeProduct("بی‌تصویر", { images: [] });
    const deleted = await makeProduct("حذف‌شده");
    for (const id of [ok, draft, noImage, deleted]) await add(id);
    await Product.updateOne({ _id: deleted }, { deletedAt: new Date() });

    expect((await panel()).map((row) => [row.title, row.hiddenReason])).toEqual([
      ["بی‌تصویر", "no_image"],
      ["پیش‌نویس", "unpublished"],
      ["سالم", null],
    ]);
    expect(await siteTitles()).toEqual(["سالم"]);
  });

  it("کارت‌ها علامت پیشنهاد فروشنده دارند و قیمت شگفت‌انگیز عوض نمی‌شود (FIX-050)", async () => {
    const [both, offerOnly, plain] = [await makeProduct("هر دو"), await makeProduct("فقط شگفت‌انگیز"), await makeProduct("ساده")];
    await add(both);
    for (const productId of [both, offerOnly]) {
      const product = await Product.findById(productId).orFail();
      await AmazingOffer.create({
        productId,
        variantId: product.variants[0]!._id,
        discountType: "percent",
        discountValue: 20,
        startAt: new Date(Date.now() - 60_000),
        endAt: new Date(Date.now() + 3_600_000),
      });
    }
    const pick = (card: { id: string; isSellerPick?: boolean; finalPrice: number; amazingOffer?: unknown }) => [
      card.id, card.isSellerPick === true, Boolean(card.amazingOffer), card.finalPrice,
    ];

    expect((await getProductCardsByIds([both, offerOnly, plain])).map(pick)).toEqual([
      [both, true, true, 800],
      [offerOnly, false, true, 800],
      [plain, false, false, 1000],
    ]);
    expect((await getSellerPickCards(1, 8)).items.map(pick)).toEqual([[both, true, true, 800]]);
    const flash = (await getAmazingOfferProductCards(100)).map(pick);
    expect(flash).toContainEqual([both, true, true, 800]);
    expect(flash).toContainEqual([offerOnly, false, true, 800]);
  });

  it("محصول پنهان جای صفحه‌بندی را نمی‌گیرد", async () => {
    for (const name of ["فرش ۱", "فرش ۲", "فرش ۳"]) await add(await makeProduct(name));
    await add(await makeProduct("پنهان", { images: [] }));

    expect((await getSellerPickCards(1, 2)).totalPages).toBe(2);
    expect(await siteTitles(1, 2)).toEqual(["فرش ۳", "فرش ۲"]);
    expect(await siteTitles(2, 2)).toEqual(["فرش ۱"]);
    expect(await siteTitles(3, 2)).toEqual([]);
  });

  it("افزودن تکراری، حتی هم‌زمان، یک ردیف می‌سازد", async () => {
    const id = await makeProduct("تکراری");
    const statuses = (await Promise.all(Array.from({ length: 8 }, () => add(id)))).map((r) => r.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(7);
    expect(await SellerPick.countDocuments({ product: id })).toBe(1);
  });

  it("تغییر ترتیب، محصول حذف‌شده از فهرست را برنمی‌گرداند", async () => {
    const [a, b] = [await makeProduct("فرش ت"), await makeProduct("فرش ث")];
    await add(a);
    await PATCH(request({ productIds: [b, a] }));
    expect(await panelTitles()).toEqual(["فرش ت"]);
  });

  it("مشتری و مهمان اجازه دیدن یا تغییر ندارند و ورودی غلط رد می‌شود", async () => {
    const id = await makeProduct("دسترسی");
    for (const [user, status] of [[customer, 403], [null, 401]] as const) {
      session.user = user;
      const responses = [await GET(), await add(id), await PATCH(request({ productIds: [id] })), await remove(id)];
      expect(responses.map((r) => r.status)).toEqual([status, status, status, status]);
    }
    expect(await SellerPick.countDocuments()).toBe(0);

    session.user = admin;
    expect((await add("x")).status).toBe(422);
    expect((await add(String(new mongoose.Types.ObjectId()))).status).toBe(404);
    expect((await PATCH(request({ productIds: [id, id] }))).status).toBe(422);
    expect((await remove("x")).status).toBe(404);
  });
});

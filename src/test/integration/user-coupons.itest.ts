import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { notifyCouponCreated } from "@/lib/notifications/events";
import { countUsableCoupons, getUserCoupons } from "@/lib/storefront/get-user-coupons";
import { Coupon } from "@/models/Coupon";
import { CouponRedemption } from "@/models/CouponRedemption";
import { Notification } from "@/models/Notification";
import { Order } from "@/models/Order";

const DAY = 86_400_000;
const user = new mongoose.Types.ObjectId();
const stranger = new mongoose.Types.ObjectId();
const tag = `T${Date.now().toString(36).toUpperCase()}`;
const couponIds: mongoose.Types.ObjectId[] = [];
const orderIds: mongoose.Types.ObjectId[] = [];

async function coupon(name: string, patch: Record<string, unknown> = {}) {
  const created = await Coupon.create({
    code: `${tag}${name}`,
    discountPercentage: 20,
    maxDiscountAmount: 500_000,
    minOrderAmount: 1_000_000,
    expiresAt: new Date(Date.now() + 10 * DAY),
    ...patch,
  });
  couponIds.push(created._id);
  return created;
}

async function use(target: { _id: mongoose.Types.ObjectId; code: string }, by = user) {
  const order = await Order.create({
    orderNumber: 800_000_000 + Math.floor(Math.random() * 99_999_999),
    customer: by,
    items: [{ product: new mongoose.Types.ObjectId(), variantId: new mongoose.Types.ObjectId(), title: "t", unit: "u", unitPrice: 1000, quantity: 1, lineTotal: 1000 }],
    shippingAddress: { recipientName: "ت", phoneNumber: "09120000000", province: "ت", city: "ت", addressLine: "آدرس", postalCode: "1234567890" },
    subtotal: 1000, shippingCost: 0, totalAmount: 800, paymentMethod: "online",
    prepaymentPercent: 100, prepaymentAmount: 800, remainingAmount: 0, status: "pending",
    discount: { source: "coupon", amount: 200, discountPercentage: 20, coupon: target._id, couponCode: target.code, rewardType: null },
  });
  orderIds.push(order._id);
  await CouponRedemption.create({ coupon: target._id, user: by, order: order._id, discountAmount: 200 });
  return order;
}

const mine = async () =>
  (await getUserCoupons(String(user), 1, { pageSize: 100 })).items.filter((c) => c.code.startsWith(tag));

beforeAll(connectToDatabase);
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Coupon.deleteMany({ _id: { $in: couponIds } });
    await CouponRedemption.deleteMany({ coupon: { $in: couponIds } });
    await Notification.deleteMany({ "ref.id": { $in: couponIds } });
    await Order.deleteMany({ _id: { $in: orderIds } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: صفحه کدهای تخفیف من (FIX-010)", () => {
  it("کد خودش، کد عمومی اعلام‌شده و کد استفاده‌شده دیده می‌شود؛ بقیه پنهان می‌ماند", async () => {
    await coupon("MINE", { type: "private", allowedUsers: [user], usageLimit: 1 });
    await coupon("OTHER", { type: "private", allowedUsers: [stranger] });
    await coupon("SECRET");
    await coupon("OFF", { type: "private", allowedUsers: [user], status: "inactive" });
    await coupon("SOON", { type: "private", allowedUsers: [user], startsAt: new Date(Date.now() + DAY) });

    const announced = await coupon("NEWS", { expiresAt: new Date(Date.now() + 5 * DAY), usageLimit: 50 });
    await notifyCouponCreated({ ...announced.toObject(), id: announced._id });

    const used = await coupon("USED", { perUserLimit: 1 });
    const order = await use(used);
    await use(announced, stranger);

    const items = await mine();
    expect(items.map((c) => [c.code.slice(tag.length), c.state])).toEqual([
      ["NEWS", "usable"],
      ["MINE", "usable"],
      ["USED", "used_up"],
    ]);
    // خرید مشتری دیگر با همان کد، اینجا دیده نمی‌شود.
    expect(items[0]).toMatchObject({ usedCount: 0, orders: [], hasSharedLimit: true, allowedUses: null });
    expect(items[1]).toMatchObject({ allowedUses: 1, isPrivate: true, maxDiscountAmount: 500_000, minOrderAmount: 1_000_000 });
    expect(items[2]).toMatchObject({
      usedCount: 1,
      orders: [{ id: String(order._id), orderNumber: order.orderNumber, discountAmount: 200 }],
    });
    expect(await countUsableCoupons(String(user))).toBeGreaterThanOrEqual(2);
  });

  it("کد حذف‌شده از پنل در سابقه می‌ماند", async () => {
    const gone = await coupon("GONE");
    await use(gone);
    await Coupon.deleteOne({ _id: gone._id });
    const card = (await mine()).find((c) => c.code === `${tag}GONE`);
    expect(card).toMatchObject({ termsUnknown: true, state: "inactive", discountPercentage: 20, usedCount: 1 });
  });

  it("صفحه‌بندی: هیچ کدی گم یا تکراری نمی‌شود", async () => {
    const all = (await getUserCoupons(String(user), 1, { pageSize: 100 })).items.map((c) => c.id);
    const paged: string[] = [];
    const { totalPages } = await getUserCoupons(String(user), 1, { pageSize: 2 });
    for (let page = 1; page <= totalPages; page++) {
      paged.push(...(await getUserCoupons(String(user), page, { pageSize: 2 })).items.map((c) => c.id));
    }
    expect(paged).toEqual(all);
    expect((await getUserCoupons(String(user), 99, { pageSize: 2 })).page).toBe(totalPages);
  });
});

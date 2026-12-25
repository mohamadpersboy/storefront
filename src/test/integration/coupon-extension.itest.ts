import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const actor = vi.hoisted(() => ({ id: "0123456789abcdef01234567" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async () => ({
    user: { id: actor.id, _id: actor.id, fullName: "مدیر", phoneNumber: "09120000000", role: "super_admin" },
    response: null,
  }),
}));

import { PATCH } from "@/app/api/v1/coupons/[id]/route";
import { connectToDatabase } from "@/lib/db/connect";
import { notifyCouponCreated } from "@/lib/notifications/events";
import { ActivityLog } from "@/models/ActivityLog";
import { Coupon } from "@/models/Coupon";
import { CouponRedemption } from "@/models/CouponRedemption";
import { Notification } from "@/models/Notification";

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const tag = `X${Date.now().toString(36).toUpperCase()}`;
const [ali, sara, reza] = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
const couponIds: mongoose.Types.ObjectId[] = [];

async function coupon(name: string, patch: Record<string, unknown> = {}) {
  const created = await Coupon.create({
    code: `${tag}${name}`,
    discountPercentage: 20,
    minOrderAmount: 0,
    expiresAt: inDays(3),
    ...patch,
  });
  couponIds.push(created._id);
  return created;
}

/** مثل فرم پنل: همهٔ فیلدها با هر ویرایش فرستاده می‌شود. */
async function edit(id: mongoose.Types.ObjectId, patch: Record<string, unknown>) {
  const now = await Coupon.findById(id).orFail().lean();
  const body = {
    discountPercentage: now.discountPercentage,
    minOrderAmount: now.minOrderAmount,
    expiresAt: now.expiresAt,
    status: now.status,
    type: now.type,
    allowedUserIds: now.allowedUsers.map(String),
    ...patch,
  };
  const res = await PATCH(
    new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: String(id) }) },
  );
  expect(res.status).toBe(200);
}

const extensions = (id: mongoose.Types.ObjectId) =>
  Notification.find({ "ref.id": id, dedupeKey: /^coupon-extended:/ }).lean();

beforeAll(connectToDatabase);
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Coupon.deleteMany({ _id: { $in: couponIds } });
    await CouponRedemption.deleteMany({ coupon: { $in: couponIds } });
    await Notification.deleteMany({ "ref.id": { $in: couponIds } });
    await ActivityLog.deleteMany({ targetId: { $in: couponIds.map(String) } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: اعلان تمدید کد تخفیف (FIX-015)", () => {
  it("کد خصوصی: فقط کسی که کد را داشت و هنوز می‌تواند استفاده کند خبر می‌گیرد", async () => {
    const c = await coupon("PRV", { type: "private", allowedUsers: [ali, sara], perUserLimit: 1 });
    await CouponRedemption.create({ coupon: c._id, user: sara, order: new mongoose.Types.ObjectId(), discountAmount: 1 });

    await edit(c._id, { expiresAt: inDays(10).toISOString(), allowedUserIds: [ali, sara, reza].map(String) });
    const sent = await extensions(c._id);
    expect(sent.map((n) => String(n.user))).toEqual([String(ali)]);
    expect(sent[0].title).toContain("تمدید شد");
    expect(sent[0].content).toContain(c.code);
  });

  it("کد عمومی: اعلام‌شده خبر می‌رود، اعلام‌نشده لو نمی‌رود", async () => {
    const known = await coupon("PUB");
    await notifyCouponCreated({ ...known.toObject(), id: known._id });
    const secret = await coupon("SEC");
    for (const c of [known, secret]) await edit(c._id, { expiresAt: inDays(9).toISOString() });

    expect((await extensions(known._id)).map((n) => n.audience)).toEqual(["public"]);
    expect(await extensions(secret._id)).toHaveLength(0);
  });

  it("کوتاه کردن مهلت، تغییر دیگر یا کد غیرفعال اعلان ندارد؛ هر تمدید تازه یک اعلان دارد", async () => {
    const c = await coupon("DUP", { type: "private", allowedUsers: [ali] });
    await edit(c._id, { expiresAt: inDays(2).toISOString() });
    await edit(c._id, { discountPercentage: 25 });
    await edit(c._id, { status: "inactive", expiresAt: inDays(5).toISOString() });
    expect(await extensions(c._id)).toHaveLength(0);

    const later = inDays(8).toISOString();
    await edit(c._id, { status: "active", expiresAt: later });
    await edit(c._id, { expiresAt: later });
    expect(await extensions(c._id)).toHaveLength(1);
    await edit(c._id, { expiresAt: inDays(12).toISOString() });
    expect(await extensions(c._id)).toHaveLength(2);
  });
});

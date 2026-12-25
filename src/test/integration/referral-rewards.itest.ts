import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const guard = vi.hoisted(() => ({ userId: "", permissions: [] as string[] }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async (permission: string) => {
    guard.permissions.push(permission);
    return { user: { id: guard.userId, _id: guard.userId, fullName: "مدیر", phoneNumber: "09120000000", role: "super_admin" }, response: null };
  },
}));

import { POST as payRoute } from "@/app/api/v1/referral-rewards/route";
import { startOfJalaliDay } from "@/lib/dashboard/tehran-period";
import { connectToDatabase } from "@/lib/db/connect";
import { lastClosedPeriod } from "@/lib/referrals/period";
import { payPeriodRewards } from "@/lib/referrals/pay-rewards";
import { getRewardOverview } from "@/lib/referrals/rewards";
import { getReferralPageData } from "@/lib/storefront/get-referral-summary";
import { ActivityLog } from "@/models/ActivityLog";
import { Notification } from "@/models/Notification";
import { Order } from "@/models/Order";
import { Referral } from "@/models/Referral";
import { ReferralPayout } from "@/models/ReferralPayout";
import { ReferralSettings, getReferralSettings } from "@/models/ReferralSettings";
import { User } from "@/models/User";
import { Wallet } from "@/models/Wallet";
import { WalletTransaction } from "@/models/WalletTransaction";

/**
 * سال ۱۳۷۰ عمدی است: دوره‌ها کل دیتابیس را جمع می‌زنند و هیچ تست
 * دیگری در این سال سفارش نمی‌سازد.
 */
const at = (jm: number, jd: number, offsetMs = 0) => new Date(startOfJalaliDay(1370, jm, jd).getTime() + offsetMs);
const PERIOD = "1370-09"; // ۲۴ آبان تا ۲۳ آذر
const PAY_DAY = at(10, 1);

let users: mongoose.Types.ObjectId[] = [];
let originalSettings: { enabled: boolean; rewardPercentage: number; rewardMonths: number | null };

async function makeUser(fullName: string) {
  const user = await User.create({
    phoneNumber: `0999${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`,
    fullName,
    role: "customer",
  });
  users.push(user._id);
  return user._id;
}

async function invite(referrer: mongoose.Types.ObjectId, name = "دوست", invitedAt = at(1, 1)) {
  const invitee = await makeUser(name);
  const referral = await Referral.create({ referrer, invitee, code: "TEST" });
  await Referral.collection.updateOne({ _id: referral._id }, { $set: { createdAt: invitedAt } });
  return invitee;
}

async function order(
  customer: mongoose.Types.ObjectId,
  deliveredAt: Date | null,
  extra: { subtotal?: number; discount?: number; orderedAt?: Date; finalStatus?: "returned" } = {},
) {
  const { subtotal = 1_000_000, discount = 0, orderedAt = at(8, 1), finalStatus } = extra;
  const status = finalStatus ?? (deliveredAt ? "delivered" : "shipped");
  const doc = await Order.create({
    orderNumber: 600_000_000 + Math.floor(Math.random() * 99_999_999),
    customer,
    items: [{ product: new mongoose.Types.ObjectId(), variantId: new mongoose.Types.ObjectId(), title: "t", unit: "u", unitPrice: subtotal, quantity: 1, lineTotal: subtotal }],
    shippingAddress: { recipientName: "ت", phoneNumber: "09120000000", province: "ت", city: "ت", addressLine: "آدرس", postalCode: "1234567890" },
    subtotal, shippingCost: 90_000, totalAmount: subtotal - discount + 90_000, paymentMethod: "online",
    ...(discount ? { discount: { source: "payment_reward", amount: discount, discountPercentage: 10, rewardType: "online" } } : {}),
    prepaymentPercent: 100, prepaymentAmount: subtotal, remainingAmount: 0, status,
    statusHistory: [
      { status: "pending" as const, changedAt: orderedAt, changedBy: customer, note: "" },
      ...(deliveredAt ? [{ status: "delivered" as const, changedAt: deliveredAt, changedBy: customer, note: "" }] : []),
      ...(finalStatus ? [{ status: finalStatus, changedAt: PAY_DAY, changedBy: customer, note: "" }] : []),
    ],
  });
  await Order.collection.updateOne({ _id: doc._id }, { $set: { createdAt: orderedAt } });
  return doc;
}

const settings = (change: { rewardPercentage?: number; rewardMonths?: number | null }) =>
  ReferralSettings.updateOne({}, { $set: { enabled: true, rewardPercentage: 10, rewardMonths: null, ...change } });
const pay = (expectedTotal: number, now = PAY_DAY) =>
  payPeriodRewards({ periodKey: PERIOD, expectedTotal, actorId: guard.userId, now });
const balance = async (user: mongoose.Types.ObjectId) => (await Wallet.findOne({ user }).lean())?.balance ?? 0;

async function cleanup() {
  const owned = { $in: users };
  await Promise.all([
    Order.deleteMany({ customer: owned }),
    Referral.deleteMany({ invitee: owned }),
    ReferralPayout.deleteMany({ referrer: owned }),
    Wallet.deleteMany({ user: owned }),
    WalletTransaction.deleteMany({ user: owned }),
    Notification.deleteMany({ user: owned }),
  ]);
  await User.collection.deleteMany({ _id: owned });
  users = [];
}

beforeAll(async () => {
  await connectToDatabase();
  await ReferralPayout.init();
  guard.userId = String(new mongoose.Types.ObjectId());
  const current = await getReferralSettings();
  originalSettings = {
    enabled: current.enabled,
    rewardPercentage: current.rewardPercentage,
    rewardMonths: current.rewardMonths,
  };
});
beforeEach(async () => {
  await cleanup();
  await settings({});
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await cleanup();
    await ReferralSettings.updateOne({}, { $set: originalSettings });
    await ActivityLog.deleteMany({ actor: guard.userId });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: پاداش دعوت دوستان (FIX-012)", () => {
  it("فقط سفارش تحویل‌شده در دوره، بدون ارسال و بعد از تخفیف حساب می‌شود", async () => {
    const referrer = await makeUser("معرف");
    const friend = await invite(referrer);
    await order(friend, at(8, 24)); // اولین لحظه دوره: ۱۰۰٬۰۰۰
    await order(friend, at(9, 24, -1), { subtotal: 500_000, discount: 100_000 }); // آخرین لحظه: ۴۰٬۰۰۰
    await order(friend, at(8, 24, -1)); // دوره قبل
    await order(friend, at(9, 24)); // دوره بعد
    await order(friend, null); // تحویل نشده
    await order(friend, at(9, 1), { finalStatus: "returned" }); // مرجوعی قبل از پرداخت
    await order(await makeUser("بی‌معرف"), at(9, 1));

    const { selected, periods } = await getRewardOverview(PAY_DAY, PERIOD);
    expect(selected).toMatchObject({ state: "payable", unpaidTotal: 140_000, paidTotal: 0 });
    expect(selected.rows).toHaveLength(1);
    expect(selected.rows[0]!.lines.map((l) => l.reward).sort()).toEqual([100_000, 40_000]);
    // سفارش مرزی گم نمی‌شود؛ در دوره بعد می‌آید.
    expect(periods.find((p) => p.key === "1370-10")!.unpaidTotal).toBe(100_000);
    expect(periods.find((p) => p.key === "1370-08")!.unpaidTotal).toBe(100_000);
  });

  it("با تأیید، پول یک بار به کیف پول می‌رود و تأیید دوباره چیزی نمی‌پردازد", async () => {
    const [a, b] = [await makeUser("الف"), await makeUser("ب")];
    await order(await invite(a), at(9, 1));
    await order(await invite(b), at(9, 2), { subtotal: 300_000 });

    expect(await pay(130_000)).toMatchObject({ kind: "done", paidCount: 2, paidTotal: 130_000, failedCount: 0 });
    expect([await balance(a), await balance(b)]).toEqual([100_000, 30_000]);
    expect(await Notification.countDocuments({ user: a, type: "referral" })).toBe(1);

    expect(await pay(130_000)).toMatchObject({ kind: "nothing_to_pay" });
    expect(await balance(a)).toBe(100_000);
  });

  it("چند تأیید هم‌زمان فقط یک بار می‌پردازد", async () => {
    const referrer = await makeUser("معرف");
    await order(await invite(referrer), at(9, 1));
    const results = await Promise.all(Array.from({ length: 6 }, () => pay(100_000)));
    expect(await balance(referrer)).toBe(100_000);
    expect(await WalletTransaction.countDocuments({ user: referrer })).toBe(1);
    expect(await ReferralPayout.countDocuments({ referrer })).toBe(1);
    expect(results.reduce((sum, r) => sum + (r.kind === "done" ? r.paidCount : 0), 0)).toBe(1);
  });

  it("پیش از روز اول ماه بعد، یا با جمع قدیمی، پرداخت نمی‌شود", async () => {
    const referrer = await makeUser("معرف");
    await order(await invite(referrer), at(9, 1));
    expect(await pay(100_000, at(9, 20))).toMatchObject({ kind: "not_payable" });
    expect(await pay(100_000, new Date(PAY_DAY.getTime() - 1))).toMatchObject({ kind: "not_payable" });
    expect(await pay(90_000)).toMatchObject({ kind: "total_changed", total: 100_000 });
    expect(await payPeriodRewards({ periodKey: "1360-01", expectedTotal: 1, actorId: guard.userId, now: PAY_DAY })).toEqual({ kind: "unknown_period" });
    expect(await balance(referrer)).toBe(0);
  });

  it("تغییر درصد بعد از پرداخت، پاداش پرداخت‌شده را عوض نمی‌کند", async () => {
    const referrer = await makeUser("معرف");
    await order(await invite(referrer), at(9, 1));
    await pay(100_000);
    await settings({ rewardPercentage: 50 });
    const { selected } = await getRewardOverview(PAY_DAY, PERIOD);
    expect(selected).toMatchObject({ unpaidTotal: 0, paidTotal: 100_000 });
    expect(selected.rows[0]).toMatchObject({ percentage: 10, amount: 100_000 });
    expect((await getReferralPageData(String(referrer), "C", PAY_DAY)).period).toMatchObject({ total: 100_000, isPaid: true });
  });

  it("بعد از پایان مدت تعیین‌شده، سفارش تازه پاداش ندارد", async () => {
    const referrer = await makeUser("معرف");
    const friend = await invite(referrer, "دوست", at(6, 10));
    await order(friend, at(9, 1), { orderedAt: at(8, 10) });
    await order(friend, at(9, 1), { orderedAt: at(8, 11) });
    await settings({ rewardMonths: 2 });
    expect((await getRewardOverview(PAY_DAY, PERIOD)).selected.unpaidTotal).toBe(100_000);
    await settings({ rewardMonths: null });
    expect((await getRewardOverview(PAY_DAY, PERIOD)).selected.unpaidTotal).toBe(200_000);
  });

  it("معرف فقط پاداش دوستان خودش را می‌بیند، نه مبلغ خرید", async () => {
    const [mine, other] = [await makeUser("من"), await makeUser("دیگری")];
    await order(await invite(mine, "سارا"), at(9, 1), { subtotal: 7_770_000 });
    await invite(mine, "بی‌خرید");
    await order(await invite(other, "غریبه"), at(9, 1));

    const data = await getReferralPageData(String(mine), "C", PAY_DAY);
    expect(data.period).toMatchObject({ total: 777_000, isPaid: false });
    expect(data.invitees.map((i) => [i.displayName, i.reward]).sort()).toEqual(
      [["سارا", 777_000], ["بی‌خرید", 0]].sort(),
    );
    expect(JSON.stringify(data)).not.toContain("7770000");
  });

  it("پرداخت از پنل در گزارش فعالیت ثبت می‌شود", async () => {
    await order(await invite(await makeUser("معرف")), at(9, 1));
    vi.useFakeTimers({ toFake: ["Date"], now: PAY_DAY });
    try {
      const res = await payRoute(
        new Request("http://t", { method: "POST", body: JSON.stringify({ period: PERIOD, expectedTotal: 100_000 }) }) as never,
      );
      expect(res.status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
    expect(await ActivityLog.countDocuments({ actor: guard.userId, action: "referral_rewards.paid" })).toBe(1);
  });

  it("مسیر پرداخت، دسترسی مدیریت کیف پول می‌خواهد و دوره جاری را رد می‌کند", async () => {
    guard.permissions = [];
    const send = async (body: unknown) =>
      (await payRoute(new Request("http://t", { method: "POST", body: JSON.stringify(body) }) as never)).status;
    // آخرین دوره بسته واقعی، سفارش آزمایشی ندارد یا روز پرداختش نرسیده.
    expect(await send({ period: lastClosedPeriod(new Date()).key, expectedTotal: 1 })).toBe(409);
    expect(await send({ period: PERIOD, expectedTotal: 1 })).toBe(404);
    expect(await send({ period: PERIOD })).toBe(422);
    expect(new Set(guard.permissions)).toEqual(new Set(["wallet.manage"]));
  });
});

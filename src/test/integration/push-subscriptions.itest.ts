import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { createECDH, randomBytes } from "node:crypto";

const h = vi.hoisted(() => ({ userId: "", send: vi.fn() }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireAuthenticatedUser: async () => ({ user: { id: h.userId }, response: null }),
}));
// سرور گوگل و اپل ساختگی است؛ هیچ پوش واقعی فرستاده نمی‌شود.
vi.mock("web-push", async (original) => ({
  ...(await original<typeof import("web-push")>()),
  sendNotification: h.send,
}));
vi.mock("@/config/env", async (original) => {
  const { env } = await original<typeof import("@/config/env")>();
  return {
    env: {
      ...env,
      VAPID_PUBLIC_KEY: createECDH("prime256v1").generateKeys("base64url"),
      VAPID_PRIVATE_KEY: randomBytes(32).toString("base64url"),
    },
  };
});

import { WebPushError } from "web-push";
import { DELETE, GET, POST } from "@/app/api/v1/push-subscriptions/route";
import { connectToDatabase } from "@/lib/db/connect";
import { notifyBackInStock, notifyOrderStatusChanged } from "@/lib/notifications/events";
import { Notification } from "@/models/Notification";
import { PushSubscription } from "@/models/PushSubscription";

const ali = new mongoose.Types.ObjectId();
const sara = new mongoose.Types.ObjectId();
const users = { $in: [ali, sara] };

const device = (name: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/itest-${name}`,
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
});
const request = (method: string, body: unknown) =>
  new Request("http://test", { method, body: JSON.stringify(body) });
const register = (user: mongoose.Types.ObjectId, name: string) => {
  h.userId = String(user);
  return POST(request("POST", device(name)));
};
const devicesOf = async (user: mongoose.Types.ObjectId) =>
  (await PushSubscription.find({ user }).lean()).map((d) => d.endpoint.split("itest-")[1]).sort();
const sentTo = () => h.send.mock.calls.map(([s]) => s.endpoint.split("itest-")[1]).sort();

beforeAll(async () => {
  await connectToDatabase();
  await PushSubscription.init();
  await Notification.init();
});
beforeEach(async () => {
  h.send.mockReset().mockResolvedValue({});
  await PushSubscription.deleteMany({ user: users });
  await Notification.deleteMany({ user: users });
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await PushSubscription.deleteMany({ user: users });
    await Notification.deleteMany({ user: users });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: دستگاه‌های پوش (FIX-061)", () => {
  it("ثبت دوباره تکراری نمی‌سازد و ورود کاربر دیگر، دستگاه را به او می‌دهد", async () => {
    expect((await register(ali, "phone")).status).toBe(200);
    await register(ali, "phone");
    expect(await devicesOf(ali)).toEqual(["phone"]);
    await register(sara, "phone");
    expect(await devicesOf(ali)).toEqual([]);
    expect(await devicesOf(sara)).toEqual(["phone"]);
  });

  it("نشانی غیر از سرویس‌های پوش ذخیره نمی‌شود", async () => {
    h.userId = String(ali);
    const res = await POST(request("POST", { ...device("x"), endpoint: "https://127.0.0.1/x" }));
    expect(res.status).toBe(422);
    expect(await devicesOf(ali)).toEqual([]);
  });

  it("هر کس فقط دستگاه خودش را خاموش می‌کند", async () => {
    await register(ali, "phone");
    h.userId = String(sara);
    await DELETE(request("DELETE", device("phone")));
    expect(await devicesOf(ali)).toEqual(["phone"]);
    h.userId = String(ali);
    await DELETE(request("DELETE", device("phone")));
    expect(await devicesOf(ali)).toEqual([]);
  });

  it("بیشتر از ده دستگاه نگه داشته نمی‌شود؛ قدیمی‌ترین می‌رود", async () => {
    for (let i = 0; i < 11; i++) await register(ali, `d${i}`);
    const left = await devicesOf(ali);
    expect(left).toHaveLength(10);
    expect(left).not.toContain("d0");
  });

  it("کلید خصوصی به مرورگر نمی‌رود", async () => {
    const { data } = await (await GET()).json();
    expect(Object.keys(data)).toEqual(["publicKey"]);
    expect(data.publicKey).toHaveLength(87);
  });
});

describe("Mongo واقعی: پوش کنار اعلان داخل سایت", () => {
  const changeStatus = (orderId: string) =>
    notifyOrderStatusChanged({
      orderId, orderNumber: 10099, customerId: String(ali), status: "shipped",
    } as Parameters<typeof notifyOrderStatusChanged>[0]);

  it("تغییر وضعیت سفارش فقط به دستگاه‌های همان مشتری و فقط یک بار می‌رود", async () => {
    await register(ali, "phone");
    await register(ali, "laptop");
    await register(sara, "other");
    const orderId = String(new mongoose.Types.ObjectId());
    await changeStatus(orderId);
    await vi.waitFor(() => expect(sentTo()).toEqual(["laptop", "phone"]));
    expect(JSON.parse(h.send.mock.calls[0]![1])).toMatchObject({
      url: `/orders/${orderId}`, tag: `order-${orderId}`,
    });
    await changeStatus(orderId);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(h.send).toHaveBeenCalledTimes(2);
  });

  it("اگر پوش نرسد، اعلان داخل سایت می‌ماند و دستگاه مرده پاک می‌شود", async () => {
    await register(ali, "dead");
    h.send.mockRejectedValue(
      Object.assign(Object.create(WebPushError.prototype), { statusCode: 410 }),
    );
    await changeStatus(String(new mongoose.Types.ObjectId()));
    await vi.waitFor(async () => expect(await devicesOf(ali)).toEqual([]));
    expect(await Notification.countDocuments({ user: ali })).toBe(1);
  });

  it("«موجود شد» فقط به کسی پوش می‌شود که اعلان تازه گرفته", async () => {
    await register(ali, "ali");
    await register(sara, "sara");
    const product = { productId: new mongoose.Types.ObjectId(), slug: "farsh", title: "فرش" };
    const wants = (user: mongoose.Types.ObjectId) => ({
      userId: String(user), sizes: [{ id: "s1", label: "۶ متری" }], alertIds: [],
    });
    await notifyBackInStock(product, [wants(ali)]);
    await vi.waitFor(() => expect(sentTo()).toEqual(["ali"]));
    h.send.mockClear();
    // علی امروز خبر این اندازه را گرفته؛ در همین دسته فقط سارا تازه است.
    await notifyBackInStock(product, [wants(ali), wants(sara)]);
    await vi.waitFor(() => expect(sentTo()).toEqual(["sara"]));
    expect(JSON.parse(h.send.mock.calls[0]![1]).url).toBe("/products/farsh");
  });
});

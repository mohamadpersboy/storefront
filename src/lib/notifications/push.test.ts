import { beforeEach, describe, expect, it, vi } from "vitest";
import { createECDH, randomBytes } from "node:crypto";

const mocks = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
  find: vi.fn(),
  deleteMany: vi.fn(),
  send: vi.fn(),
}));
vi.mock("@/config/env", () => ({ env: mocks.env }));
vi.mock("@/lib/db/connect", () => ({ connectToDatabase: vi.fn() }));
vi.mock("@/models/PushSubscription", () => ({
  PushSubscription: {
    find: (q: unknown) => ({ lean: () => mocks.find(q) }),
    deleteMany: mocks.deleteMany,
  },
}));
vi.mock("web-push", async (original) => ({
  ...(await original<typeof import("web-push")>()),
  sendNotification: mocks.send,
}));

import { WebPushError } from "web-push";
import { getPushPublicKey, sendPushMessages } from "./push";

const ecdh = createECDH("prime256v1");
const publicKey = ecdh.generateKeys("base64url");
const privateKey = randomBytes(32).toString("base64url");
const message = { userId: "u1", title: "t", body: "b", url: "/orders/1", tag: "order-1" };
const device = (id: string, user = "u1") => ({
  _id: id,
  user,
  endpoint: `https://fcm.googleapis.com/fcm/send/SECRET-${id}`,
  keys: { p256dh: "p", auth: "a" },
});
const pushError = (status: number) =>
  Object.assign(Object.create(WebPushError.prototype), { statusCode: status });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.VAPID_PUBLIC_KEY = publicKey;
  mocks.env.VAPID_PRIVATE_KEY = privateKey;
  mocks.send.mockResolvedValue({});
});

describe("getPushPublicKey", () => {
  it("is null when a key is missing or malformed", () => {
    expect(getPushPublicKey()).toBe(publicKey);
    mocks.env.VAPID_PRIVATE_KEY = "broken";
    expect(getPushPublicKey()).toBeNull();
    mocks.env.VAPID_PRIVATE_KEY = undefined;
    expect(getPushPublicKey()).toBeNull();
  });
});

describe("sendPushMessages", () => {
  it("does nothing without keys", async () => {
    mocks.env.VAPID_PUBLIC_KEY = undefined;
    await sendPushMessages([message]);
    expect(mocks.find).not.toHaveBeenCalled();
  });

  it("sends each user their own message on every device", async () => {
    mocks.find.mockResolvedValue([device("1"), device("2"), device("3", "u2")]);
    await sendPushMessages([message, { ...message, userId: "u2", title: "t2" }]);
    const sent = mocks.send.mock.calls.map(([s, p]) => [s.endpoint.slice(-1), JSON.parse(p).title]);
    expect(sent.sort()).toEqual([["1", "t"], ["2", "t"], ["3", "t2"]]);
  });

  it("deletes dead devices only, and never logs a device address", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.find.mockResolvedValue([device("1"), device("2"), device("3")]);
    mocks.send.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint.endsWith("1")) throw pushError(410);
      if (s.endpoint.endsWith("2")) throw pushError(500);
    });
    await sendPushMessages([message]);
    expect(mocks.deleteMany).toHaveBeenCalledWith({ _id: { $in: ["1"] } });
    expect(JSON.stringify(log.mock.calls)).toContain("fcm.googleapis.com 500");
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET");
    log.mockRestore();
  });

  it("never throws when the database is down", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.find.mockRejectedValue(new Error("down"));
    await expect(sendPushMessages([message])).resolves.toBeUndefined();
    log.mockRestore();
  });
});

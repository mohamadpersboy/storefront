import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint, pushSubscriptionSchema } from "./push-subscriptions";

describe("isAllowedPushEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://fcm.googleapis.com@127.0.0.1/x",
    "https://fcm.googleapis.com.evil.com/x",
    "https://evilpush.apple.com/x",
    "https://127.0.0.1/x",
    "https://mongo:27017/",
    "nope",
  ])("rejects %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(false));
});

it("rejects keys of the wrong length", () => {
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
  const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };
  expect(pushSubscriptionSchema.safeParse({ endpoint, keys }).success).toBe(true);
  expect(
    pushSubscriptionSchema.safeParse({ endpoint, keys: { ...keys, auth: "short" } }).success,
  ).toBe(false);
});

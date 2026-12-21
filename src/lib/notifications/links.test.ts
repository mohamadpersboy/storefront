import { describe, expect, it } from "vitest";
import { isSafeNotificationImageUrl, isSafeNotificationLink } from "./links";

describe("isSafeNotificationLink", () => {
  it.each(["/orders/123", "/", "https://example.com/a?b=1"])("accepts %s", (v) => {
    expect(isSafeNotificationLink(v)).toBe(true);
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,x",
    "http://example.com",
    "//evil.test",
    "/\\evil.test",
    "/a b",
    "",
    "orders/1",
  ])("rejects %s", (v) => {
    expect(isSafeNotificationLink(v)).toBe(false);
  });
});

describe("isSafeNotificationImageUrl", () => {
  it("accepts only UUID WebP images from the notifications upload folder", () => {
    const base = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");
    const id = "00000000-0000-4000-8000-000000000001.webp";
    expect(isSafeNotificationImageUrl(base + "/notifications/" + id)).toBe(true);
    expect(isSafeNotificationImageUrl(base + "/products/" + id)).toBe(false);
    expect(isSafeNotificationImageUrl("https://evil.test/notifications/" + id)).toBe(false);
    expect(isSafeNotificationImageUrl(base + "/notifications/x.jpg")).toBe(false);
  });
});

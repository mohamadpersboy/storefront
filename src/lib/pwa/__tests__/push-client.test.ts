import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeBase64Url, disablePushBeforeLogout, enablePush, getPushState, isIosDevice } from "../push-client";

const KEY = "B".repeat(87);

function stubBrowser({
  permission = "granted",
  subscription = null as null | { endpoint: string; unsubscribe: () => Promise<boolean> },
  publicKey = KEY as string | null,
  registerOk = true,
  userAgent = "Android",
} = {}) {
  const subscribe = vi.fn().mockResolvedValue({ endpoint: "new", unsubscribe: vi.fn() });
  const registration = {
    pushManager: { getSubscription: async () => subscription, subscribe },
  };
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? { ok: registerOk }
      : { ok: true, json: async () => ({ data: { publicKey } }) },
  );
  const notification = { permission, requestPermission: vi.fn().mockResolvedValue(permission) };
  vi.stubGlobal("navigator", {
    userAgent,
    maxTouchPoints: 5,
    serviceWorker: { getRegistration: async () => registration, ready: Promise.resolve(registration) },
  });
  vi.stubGlobal("window", { PushManager: class {}, Notification: notification });
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("fetch", fetchMock);
  const methods = () => fetchMock.mock.calls.map(([, init]) => init?.method ?? "GET");
  return { subscribe, methods };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("getPushState", () => {
  it("is unavailable when the server has no keys", async () => {
    stubBrowser({ publicKey: null });
    expect(await getPushState()).toBe("unavailable");
  });

  it("asks iPhone users to install first, and hides itself in other old browsers", async () => {
    stubBrowser({ userAgent: "iPhone" });
    vi.stubGlobal("window", {});
    expect(await getPushState()).toBe("needs-install");
    stubBrowser();
    vi.stubGlobal("window", {});
    expect(await getPushState()).toBe("unavailable");
  });

  it("reports blocked and off without registering anything", async () => {
    let browser = stubBrowser({ permission: "denied" });
    expect(await getPushState()).toBe("blocked");
    expect(browser.methods()).not.toContain("POST");
    browser = stubBrowser();
    expect(await getPushState()).toBe("off");
    expect(browser.methods()).not.toContain("POST");
  });

  it("re-registers an existing subscription, and is off if the server refuses it", async () => {
    const subscription = { endpoint: "e", unsubscribe: vi.fn() };
    const { methods } = stubBrowser({ subscription });
    expect(await getPushState()).toBe("on");
    expect(methods()).toContain("POST");
    stubBrowser({ subscription, registerOk: false });
    expect(await getPushState()).toBe("off");
  });
});

describe("enablePush", () => {
  it("drops a stale subscription, subscribes with the server key and registers", async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true);
    const { subscribe } = stubBrowser({ subscription: { endpoint: "old", unsubscribe } });
    expect(await enablePush()).toBe("on");
    expect(unsubscribe).toHaveBeenCalled();
    expect(subscribe.mock.calls[0]![0].applicationServerKey).toEqual(decodeBase64Url(KEY));
  });

  it("does not subscribe without permission", async () => {
    const { subscribe } = stubBrowser({ permission: "denied" });
    expect(await enablePush()).toBe("blocked");
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("throws when the server rejects the device", async () => {
    stubBrowser({ registerOk: false });
    await expect(enablePush()).rejects.toThrow();
  });
});

it("logout is never blocked by a push service that does not answer", async () => {
  vi.useFakeTimers();
  stubBrowser({ subscription: { endpoint: "e", unsubscribe: () => new Promise(() => undefined) } });
  const done = disablePushBeforeLogout();
  await vi.advanceTimersByTimeAsync(3000);
  await expect(done).resolves.toBeUndefined();
});

it("recognises iPhone and iPadOS, not a real Mac", () => {
  expect(isIosDevice({ userAgent: "iPhone", maxTouchPoints: 5 })).toBe(true);
  expect(isIosDevice({ userAgent: "Macintosh", maxTouchPoints: 5 })).toBe(true);
  expect(isIosDevice({ userAgent: "Macintosh", maxTouchPoints: 0 })).toBe(false);
});

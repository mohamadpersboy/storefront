import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PRODUCT = "a".repeat(24);
const SIZE = "b".repeat(24);

function stubStorage(blocked = false) {
  const data = new Map<string, string>();
  const guard = () => {
    if (blocked) throw new Error("blocked");
  };
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (guard(), data.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void data.set(k, v)),
  });
}

const fetchMock = vi.fn();
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));
const load = () => import("@/lib/storefront/product-activity");

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: new Date("2026-12-25T12:00:00Z") });
  stubStorage();
  fetchMock.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("شمارش در مرورگر", () => {
  it("هر محصول روزی یک بار، حتی بعد از باز شدن دوباره صفحه؛ فردا دوباره", async () => {
    const first = await load();
    await Promise.all([first.sendProductActivity("view", PRODUCT), first.sendProductActivity("view", PRODUCT)]);
    vi.resetModules();
    const reloaded = await load();
    await reloaded.sendProductActivity("view", PRODUCT);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date("2026-12-25T20:30:00Z"));
    await reloaded.sendProductActivity("view", PRODUCT);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("درخواست ناموفق شمرده‌شده حساب نمی‌شود", async () => {
    const { sendProductActivity } = await load();
    fetchMock.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: false });
    for (let i = 0; i < 4; i++) await sendProductActivity("view", PRODUCT);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("با حافظه بسته هم در همان صفحه تکراری نمی‌فرستد", async () => {
    stubStorage(true);
    const { sendProductActivity } = await load();
    await sendProductActivity("view", PRODUCT);
    await sendProductActivity("view", PRODUCT);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("علاقه‌مندی همراه اندازه انتخاب‌شده ثبت می‌شود", async () => {
    const { sendFavoriteActivity, setSelectedVariant } = await load();
    sendFavoriteActivity(PRODUCT);
    setSelectedVariant(PRODUCT, SIZE);
    sendFavoriteActivity(PRODUCT);
    expect(sent()).toEqual([
      { event: "favorite", productId: PRODUCT, variantId: null },
      { event: "favorite", productId: PRODUCT, variantId: SIZE },
    ]);
  });
});

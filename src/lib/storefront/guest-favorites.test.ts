import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_GUEST_FAVORITES,
  addGuestFavorite,
  isGuestFavorite,
  mergeGuestFavorites,
  readGuestFavorites,
  removeGuestFavorites,
} from "./guest-favorites";

const id = (n: number) => n.toString(16).padStart(24, "0");
const KEY = "sf-guest-favorites";

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});

describe("علاقه‌مندی بدون ورود", () => {
  it("جدیدترین اول می‌ماند، تکراری نمی‌شود و حذف می‌شود", () => {
    addGuestFavorite(id(1));
    addGuestFavorite(id(2));
    addGuestFavorite(id(1));
    expect(readGuestFavorites()).toEqual([id(1), id(2)]);
    removeGuestFavorites([id(1)]);
    expect([isGuestFavorite(id(1)), isGuestFavorite(id(2))]).toEqual([false, true]);
  });

  it("از سقف بیشتر نمی‌شود و قدیمی‌ترین کنار می‌رود", () => {
    for (let n = 0; n <= MAX_GUEST_FAVORITES; n++) addGuestFavorite(id(n));
    const saved = readGuestFavorites();
    expect(saved).toHaveLength(MAX_GUEST_FAVORITES);
    expect(saved).not.toContain(id(0));
  });

  it("دادهٔ خراب نادیده گرفته می‌شود و حافظهٔ بسته خطا نمی‌دهد", () => {
    localStorage.setItem(KEY, JSON.stringify([id(1), "bad", 5, id(1)]));
    expect(readGuestFavorites()).toEqual([id(1)]);
    localStorage.setItem(KEY, "{bad");
    expect(readGuestFavorites()).toEqual([]);
    vi.stubGlobal("localStorage", undefined);
    expect(addGuestFavorite(id(1))).toBe(false);
  });
});

describe("انتقال به حساب بعد از ورود", () => {
  it("فهرست خالی درخواستی نمی‌فرستد", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await mergeGuestFavorites()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("بعد از موفقیت فقط موردهای فرستاده‌شده پاک می‌شوند", async () => {
    addGuestFavorite(id(1));
    vi.stubGlobal("fetch", vi.fn(async () => {
      addGuestFavorite(id(2)); // تب دیگر، وسط درخواست
      return { ok: true };
    }));
    expect(await mergeGuestFavorites()).toBe(true);
    expect(readGuestFavorites()).toEqual([id(2)]);
  });

  it("با خطای سرور یا شبکه، فهرست در مرورگر می‌ماند", async () => {
    addGuestFavorite(id(1));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false })));
    expect(await mergeGuestFavorites()).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await mergeGuestFavorites()).toBe(false);
    expect(readGuestFavorites()).toEqual([id(1)]);
  });
});

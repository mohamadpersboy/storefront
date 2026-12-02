import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 6 — منطق تصمیم Fallback (Mock). رفتار واقعی روی Replica Set واقعی در
 * `src/test/integration/transaction-no-fallback.itest.ts` اثبات می‌شود.
 */
const { state } = vi.hoisted(() => ({
  state: { standalone: false, helloFails: false, txError: null as Error | null, sessions: 0, ended: 0 },
}));

vi.mock("mongoose", () => {
  const session = {
    withTransaction: async (cb: () => Promise<void>) => {
      if (state.txError) throw state.txError;
      await cb();
    },
    endSession: async () => {
      state.ended += 1;
    },
  };
  return {
    default: {
      startSession: async () => {
        state.sessions += 1;
        return session;
      },
      connection: {
        db: {
          admin: () => ({
            command: async () => {
              if (state.helloFails) throw new Error("hello failed");
              return state.standalone ? { isWritablePrimary: true } : { setName: "rs0", isWritablePrimary: true };
            },
          }),
        },
      },
    },
  };
});

import { runInTransaction } from "@/lib/db/transaction";

const STANDALONE_MSG = "Transaction numbers are only allowed on a replica set member or mongos";
const err = (message: string, code?: number) => Object.assign(new Error(message), code === undefined ? {} : { code });

beforeEach(() => {
  Object.assign(state, { standalone: false, helloFails: false, txError: null, sessions: 0, ended: 0 });
  delete process.env.REQUIRE_MONGO_TRANSACTIONS;
});
afterEach(() => {
  delete process.env.REQUIRE_MONGO_TRANSACTIONS;
});

describe("runInTransaction — تصمیم Fallback", () => {
  it("1: موفق ← Session غیر null و بدون اجرای دوباره", async () => {
    const seen: (boolean)[] = [];
    await runInTransaction(async (s) => void seen.push(s !== null));
    expect(seen).toEqual([true]);
  });

  it("2: Standalone واقعی + پیام مشخص ← یک‌بار با Session=null اجرا می‌شود (سازگاری Dev)", async () => {
    state.standalone = true;
    state.txError = err(STANDALONE_MSG, 20);
    const seen: (boolean)[] = [];
    await runInTransaction(async (s) => void seen.push(s !== null));
    expect(seen).toEqual([false]);
  });

  it("3: Replica Set + همان پیام ← خطا بالا می‌رود، بدون اجرای بدون Session", async () => {
    state.txError = err(STANDALONE_MSG, 20);
    const fn = vi.fn(async () => undefined);
    await expect(runInTransaction(fn)).rejects.toThrow(/Transaction numbers/);
    expect(fn).not.toHaveBeenCalled();
  });

  it("4: فقط code=20 با پیام دیگر (حتی Standalone) ← بدون Fallback", async () => {
    state.standalone = true;
    state.txError = err("some other IllegalOperation", 20);
    const fn = vi.fn(async () => undefined);
    await expect(runInTransaction(fn)).rejects.toThrow("some other IllegalOperation");
    expect(fn).not.toHaveBeenCalled();
  });

  it("5: REQUIRE_MONGO_TRANSACTIONS=1 ← حتی روی Standalone هیچ Fallback نیست", async () => {
    process.env.REQUIRE_MONGO_TRANSACTIONS = "1";
    state.standalone = true;
    state.txError = err(STANDALONE_MSG, 20);
    const fn = vi.fn(async () => undefined);
    await expect(runInTransaction(fn)).rejects.toThrow(/Transaction numbers/);
    expect(fn).not.toHaveBeenCalled();
  });

  it("6: تشخیص Topology ناموفق ← Fail-closed (خطا بالا می‌رود)", async () => {
    state.helloFails = true;
    state.txError = err(STANDALONE_MSG, 20);
    const fn = vi.fn(async () => undefined);
    await expect(runInTransaction(fn)).rejects.toThrow(/Transaction numbers/);
    expect(fn).not.toHaveBeenCalled();
  });

  it("7: خطای معمولی ← بالا می‌رود و Session همیشه بسته می‌شود", async () => {
    await expect(runInTransaction(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(state.ended).toBe(state.sessions);
  });
});

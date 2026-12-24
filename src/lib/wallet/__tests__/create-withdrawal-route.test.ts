/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 5 — ثبت درخواست برداشت (`POST /api/v1/wallet/withdrawals`).
 *
 * Fake Store اتمیک در حافظه. این تست‌ها منطق «کسر + ثبت درخواست + جبران» را
 * اثبات می‌کنند، نه هم‌زمانی/Transaction/Unique Index واقعی MongoDB (NOT VERIFIED
 * تا اجرای تست Integration در CI).
 */
type WalletRow = { _id: string; user: string; balance: number; appliedOperationKeys: string[] };
type Tx = { idempotencyKey?: string; user: string; type: string; amount: number };

const wallets = new Map<string, WalletRow>();
const txs: Tx[] = [];
const requests: { _id: string; user: string; amount: number; status: string }[] = [];
const hooks = { failRequestCreateOnce: false, failRefundOnce: false };

function q<T>(get: () => T) {
  const o = {
    session: () => o,
    select: () => o,
    lean: async () => get(),
    then: (res: (v: T) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(get()).then(res, rej),
  };
  return o;
}

vi.mock("@/lib/db/connect", () => ({ connectToDatabase: async () => undefined }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireAuthenticatedUser: async () => ({ user: { id: "u1" }, response: null }),
}));
vi.mock("@/lib/db/transaction", () => ({ runInTransaction: (fn: (s: null) => unknown) => fn(null) }));
vi.mock("@/models/CustomerBankAccount", () => ({
  CustomerBankAccount: {
    findOne: () => q(() => ({ ownerName: "Ali", cardNumber: "6037000000000000", iban: null })),
  },
}));

vi.mock("@/models/WithdrawalRequest", () => ({
  WithdrawalRequest: {
    create: async (d: any) => {
      if (hooks.failRequestCreateOnce) {
        hooks.failRequestCreateOnce = false;
        throw new Error("db down");
      }
      const doc = Array.isArray(d) ? d[0] : d;
      const row = { _id: String(doc._id ?? `wr-${requests.length + 1}`), user: String(doc.user), amount: doc.amount, status: doc.status };
      requests.push(row);
      const out = { _id: row._id, id: row._id, amount: row.amount, status: row.status };
      return Array.isArray(d) ? [out] : out; // Mongoose: فرم آرایه‌ای ← آرایه
    },
  },
}));

vi.mock("@/models/Wallet", () => ({
  Wallet: {
    findOne: (f: any) =>
      q(() => {
        const w = [...wallets.values()].find((x) => x.user === f.user);
        if (!w) return null;
        if (f.appliedOperationKeys && !w.appliedOperationKeys.includes(f.appliedOperationKeys)) return null;
        return w;
      }),
    exists: async (f: any) => {
      const w = [...wallets.values()].find((x) => x.user === f.user);
      return w && w.appliedOperationKeys.includes(f.appliedOperationKeys) ? { _id: w._id } : null;
    },
    create: async (d: { user: string; balance: number }) => {
      const w = { _id: `w-${d.user}`, user: d.user, balance: d.balance, appliedOperationKeys: [] as string[] };
      wallets.set(w._id, w);
      return w;
    },
    findOneAndUpdate: (f: any, u: any) => {
      const w = [...wallets.values()].find((x) => x.user === f.user);
      const blocked = f.appliedOperationKeys && w?.appliedOperationKeys.includes(f.appliedOperationKeys.$ne);
      const lacksBalance = f.balance?.$gte !== undefined && (w?.balance ?? 0) < f.balance.$gte;
      if (!w || blocked || lacksBalance) return q(() => null);
      if (hooks.failRefundOnce && u.$inc.balance > 0) {
        hooks.failRefundOnce = false;
        throw new Error("db down");
      }
      w.balance += u.$inc.balance;
      if (u.$push) w.appliedOperationKeys.push(u.$push.appliedOperationKeys);
      return q(() => ({ ...w }));
    },
  },
}));

vi.mock("@/models/WalletTransaction", () => ({
  WalletTransaction: {
    findOne: ({ idempotencyKey }: { idempotencyKey: string }) =>
      q(() => (txs.some((t) => t.idempotencyKey === idempotencyKey) ? { _id: "t" } : null)),
    create: async (docs: any[]) => {
      const d = docs[0];
      if (d.idempotencyKey && txs.some((t) => t.idempotencyKey === d.idempotencyKey)) {
        throw Object.assign(new Error("dup"), { code: 11000 });
      }
      txs.push({ idempotencyKey: d.idempotencyKey, user: String(d.user), type: d.type, amount: d.amount });
    },
  },
}));

import { POST } from "@/app/api/v1/wallet/withdrawals/route";

const bal = () => wallets.get("w-u1")!.balance;
const post = (amount: number) =>
  POST(
    new Request("http://localhost/api/v1/wallet/withdrawals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amount }),
    }),
  );

beforeEach(() => {
  wallets.clear();
  txs.length = 0;
  requests.length = 0;
  hooks.failRequestCreateOnce = false;
  hooks.failRefundOnce = false;
  wallets.set("w-u1", { _id: "w-u1", user: "u1", balance: 100_000, appliedOperationKeys: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /wallet/withdrawals — ثبت ناقص", () => {
  it("1: ثبت موفق: یک کسر و یک درخواست", async () => {
    const res = await post(60_000);
    expect(res.status).toBe(201);
    expect(bal()).toBe(40_000);
    expect(requests).toHaveLength(1);
    expect(txs.filter((t) => t.type === "debit")).toHaveLength(1);
  });

  it("2: شکست ساخت درخواست بعد از کسر ← پول برمی‌گردد و درخواستی نیست (REPRO)", async () => {
    hooks.failRequestCreateOnce = true;
    await post(60_000).catch(() => undefined);
    expect(requests).toHaveLength(0);
    expect(bal()).toBe(100_000);
  });

  it("3: کسر و استرداد هر کدام کلید Idempotency یکتای همان برداشت دارند", async () => {
    hooks.failRequestCreateOnce = true;
    await post(60_000).catch(() => undefined);
    const keys = txs.map((t) => t.idempotencyKey);
    expect(keys.every((k) => typeof k === "string" && k.includes(":"))).toBe(true);
    expect(keys.some((k) => k?.startsWith("withdrawal-debit:"))).toBe(true);
    expect(keys.some((k) => k?.startsWith("withdrawal-refund:"))).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("4: موجودی ناکافی ← ۴۲۲، بدون کسر و بدون درخواست", async () => {
    const res = await post(150_000);
    expect(res.status).toBe(422);
    expect(bal()).toBe(100_000);
    expect(requests).toHaveLength(0);
    expect(txs).toHaveLength(0);
  });

  it("5: شکست استرداد هم پنهان نمی‌ماند: پاسخ خطا و لاگ بدون اطلاعات حساس", async () => {
    hooks.failRequestCreateOnce = true;
    hooks.failRefundOnce = true;
    const res = await post(60_000).catch(() => null);
    // کسر مانده و استرداد نشده؛ باید قابل شناسایی باشد (لاگ خطا) و موفقیت گزارش نشود.
    expect(res === null || res.status >= 500).toBe(true);
    expect((console.error as any).mock.calls.length).toBeGreaterThan(0);
    const logged = JSON.stringify((console.error as any).mock.calls);
    expect(logged).not.toMatch(/6037\d{12}/);
  });

  it("6: مبلغ کم هم ثبت می‌شود؛ حداقل ندارد (FIX-008)", async () => {
    expect((await post(1000)).status).toBe(201);
    expect(bal()).toBe(99_000);
  });

  it("7: دلیل دقیق رد مبلغ در پیام می‌آید (FIX-008)", async () => {
    const res = await post(0);
    expect(res.status).toBe(422);
    expect((await res.json()).message).toBe("مبلغ باید بیشتر از صفر باشد");
    expect(requests).toHaveLength(0);
  });
});

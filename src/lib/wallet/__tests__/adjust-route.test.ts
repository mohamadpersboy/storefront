/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 5 — تعدیل دستی کیف پول (`POST /api/v1/wallets/[userId]/adjust`).
 * Fake Store اتمیک در حافظه؛ هم‌زمانی/Unique Index واقعی NOT VERIFIED تا Integration در CI.
 */
type WalletRow = { _id: string; user: string; balance: number; appliedOperationKeys: string[] };
const wallets = new Map<string, WalletRow>();
const txs: { idempotencyKey?: string; user: string; type: string; amount: number }[] = [];
const logs: string[] = [];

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
  requireApiUser: async () => ({ user: { id: "admin1" }, response: null }),
}));
vi.mock("@/lib/audit/log-activity", () => ({
  logActivity: async (a: { description: string }) => {
    logs.push(a.description);
  },
}));
vi.mock("@/models/User", () => ({
  User: { findById: () => q(() => ({ phoneNumber: "09120000000" })) },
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
      const lacks = f.balance?.$gte !== undefined && (w?.balance ?? 0) < f.balance.$gte;
      if (!w || blocked || lacks) return q(() => null);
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

import { POST } from "@/app/api/v1/wallets/[userId]/adjust/route";

const ATTEMPT_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const call = (userId: string, body: Record<string, unknown>) =>
  POST(
    new Request(`http://localhost/api/v1/wallets/${userId}/adjust`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ userId }) },
  );
const bal = (u: string) => wallets.get(`w-${u}`)!.balance;
const body = (extra: Record<string, unknown> = {}) => ({ type: "credit", amount: 10_000, reason: "هدیه", ...extra });

beforeEach(() => {
  wallets.clear();
  txs.length = 0;
  logs.length = 0;
  wallets.set("w-u1", { _id: "w-u1", user: "u1", balance: 0, appliedOperationKeys: [] });
  wallets.set("w-u2", { _id: "w-u2", user: "u2", balance: 0, appliedOperationKeys: [] });
});

describe("POST /wallets/[userId]/adjust — Idempotency", () => {
  it("1: ارسال تکراری با همان کلید فقط یک‌بار اعمال می‌شود (REPRO)", async () => {
    const a = await call("u1", body({ idempotencyKey: ATTEMPT_ID }));
    const b = await call("u1", body({ idempotencyKey: ATTEMPT_ID }));
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(bal("u1")).toBe(10_000);
    expect(txs).toHaveLength(1);
  });

  it("2: ارسال تکراری، لاگ فعالیت (Audit) دوباره نمی‌سازد", async () => {
    await call("u1", body({ idempotencyKey: ATTEMPT_ID }));
    await call("u1", body({ idempotencyKey: ATTEMPT_ID }));
    expect(logs).toHaveLength(1);
  });

  it("3: همان کلید برای کاربر دیگر اثر جداگانه دارد (کلید با کاربر ترکیب می‌شود)", async () => {
    await call("u1", body({ idempotencyKey: ATTEMPT_ID }));
    await call("u2", body({ idempotencyKey: ATTEMPT_ID }));
    expect(bal("u1")).toBe(10_000);
    expect(bal("u2")).toBe(10_000);
  });

  it("4: کلیدهای متفاوت = دو تعدیل مستقل", async () => {
    await call("u1", body({ idempotencyKey: ATTEMPT_ID }));
    await call("u1", body({ idempotencyKey: "1a2b3c4d-0000-4000-8000-000000000001" }));
    expect(bal("u1")).toBe(20_000);
  });

  it("5: بدون کلید رفتار قبلی حفظ می‌شود (سازگاری)", async () => {
    await call("u1", body());
    await call("u1", body());
    expect(bal("u1")).toBe(20_000);
  });

  it("6: کلید نامعتبر ← ۴۲۲ و بدون تغییر موجودی", async () => {
    const res = await call("u1", body({ idempotencyKey: "x y" }));
    expect(res.status).toBe(422);
    expect(bal("u1")).toBe(0);
  });

  it("7: کسر با کلید تکراری موجودی را دوباره کم نمی‌کند", async () => {
    wallets.get("w-u1")!.balance = 50_000;
    await call("u1", body({ type: "debit", idempotencyKey: ATTEMPT_ID }));
    await call("u1", body({ type: "debit", idempotencyKey: ATTEMPT_ID }));
    expect(bal("u1")).toBe(40_000);
  });

  it("8: [ریسک شناخته‌شده — منتظر تصمیم] appliedOperationKeys به‌ازای هر عملیات کلیددار یک عضو اضافه می‌کند و سقف ندارد", async () => {
    for (let i = 0; i < 60; i++) {
      await call("u1", body({ idempotencyKey: `0000000000000000-key-${String(i).padStart(4, "0")}` }));
    }
    // مشخصه‌نگاری رفتار فعلی: رشد بی‌سقف. اگر تصمیم «سقف/پنجره» اجرا شد، این تست باید عمداً تغییر کند.
    expect(wallets.get("w-u1")!.appliedOperationKeys).toHaveLength(60);
  });
});

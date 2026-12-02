import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { runInTransaction } from "@/lib/db/transaction";

/**
 * Phase 6 — روی Replica Set واقعی: شکست یک Transaction هرگز نباید به اجرای «بدون Session»
 * برگردد. قبلاً هر خطای `code === 20` (IllegalOperation) از هر منبعی، Transaction را Abort و
 * تابع را دوباره بدون Session اجرا می‌کرد؛ یعنی بخشی از کار (مثلاً کسر کیف پول) خارج از
 * Transaction ماندگار می‌شد.
 */
const COL = "tx_nofallback_probe";
const col = () => mongoose.connection.collection(COL);
const opts = (session: mongoose.ClientSession | null) => (session ? { session } : {});

beforeAll(async () => {
  await connectToDatabase();
});
beforeEach(async () => {
  await col().deleteMany({});
});
afterAll(async () => {
  await col().drop().catch(() => undefined);
  await mongoose.disconnect();
});

describe("Mongo واقعی (Replica Set): بدون بازگشت به حالت بدون Session", () => {
  it("1: خطای کد ۲۰ در میانه کار (نامرتبط با Topology) ← Rollback کامل، فقط یک‌بار اجرا، بدون اثر ماندگار (REPRO)", async () => {
    let calls = 0;
    const sessions: boolean[] = [];
    await expect(
      runInTransaction(async (session) => {
        calls += 1;
        sessions.push(session !== null);
        await col().insertOne({ tag: "partial" }, opts(session));
        throw Object.assign(new Error("IllegalOperation unrelated to topology"), { code: 20 });
      }),
    ).rejects.toMatchObject({ code: 20 });
    expect(calls).toBe(1);
    expect(sessions).toEqual([true]);
    expect(await col().countDocuments({ tag: "partial" })).toBe(0);
  });

  it("2: خطای عادی (غیر ۲۰) هم دوباره اجرا نمی‌شود و Rollback کامل است", async () => {
    let calls = 0;
    await expect(
      runInTransaction(async (session) => {
        calls += 1;
        await col().insertOne({ tag: "plain" }, opts(session));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(calls).toBe(1);
    expect(await col().countDocuments({ tag: "plain" })).toBe(0);
  });

  it("3: پیام «Transaction numbers are only allowed…» روی Replica Set هم نباید باعث اجرای بدون Session شود", async () => {
    let calls = 0;
    await expect(
      runInTransaction(async (session) => {
        calls += 1;
        await col().insertOne({ tag: "msg" }, opts(session));
        throw Object.assign(new Error("Transaction numbers are only allowed on a replica set member or mongos"), {
          code: 20,
        });
      }),
    ).rejects.toThrow(/Transaction numbers/);
    expect(calls).toBe(1);
    expect(await col().countDocuments({ tag: "msg" })).toBe(0);
  });

  it("4: مسیر موفق هنوز Session واقعی دارد و Commit می‌شود", async () => {
    let sawSession = false;
    await runInTransaction(async (session) => {
      sawSession = session !== null;
      await col().insertOne({ tag: "ok" }, opts(session));
    });
    expect(sawSession).toBe(true);
    expect(await col().countDocuments({ tag: "ok" })).toBe(1);
  });
});

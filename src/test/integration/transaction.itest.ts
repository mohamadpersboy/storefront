import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { runInTransaction } from "@/lib/db/transaction";

/**
 * Real MongoDB replica set: proves runInTransaction really runs a transaction
 * (not the no-session fallback) and that a failure rolls everything back.
 * Evidence comes from three places: the session inside the callback, document
 * isolation before commit, and the server's own transaction counters.
 */
const A = "tx_probe_a";
const B = "tx_probe_b";
const col = (name: string) => mongoose.connection.collection(name);

async function txStats() {
  const s = await mongoose.connection.db!.admin().command({ serverStatus: 1 });
  return {
    committed: Number(s.transactions.totalCommitted),
    aborted: Number(s.transactions.totalAborted),
  };
}

beforeAll(async () => {
  await connectToDatabase();
  await col(A).deleteMany({});
  await col(B).deleteMany({});
  await col(B).createIndex({ k: 1 }, { unique: true });
});

afterAll(async () => {
  await col(A).drop().catch(() => undefined);
  await col(B).drop().catch(() => undefined);
  await mongoose.disconnect();
});

describe("Mongo واقعی: Transaction", () => {
  it("مسیر موفق: Session واقعی، Commit، دو Collection با هم", async () => {
    const before = await txStats();
    let sawSession = false;
    await runInTransaction(async (session) => {
      sawSession = session !== null;
      await col(A).insertOne({ tag: "ok" }, { session: session! });
      await col(B).insertOne({ k: "ok" }, { session: session! });
    });
    expect(sawSession).toBe(true);
    expect(await col(A).countDocuments({ tag: "ok" })).toBe(1);
    expect(await col(B).countDocuments({ k: "ok" })).toBe(1);
    const after = await txStats();
    expect(after.committed).toBeGreaterThan(before.committed);
  });

  it("قبل از Commit، تغییر بیرون از Session دیده نمی‌شود (Isolation)", async () => {
    let outsideSaw: unknown = "unset";
    let insideSaw: unknown = "unset";
    await runInTransaction(async (session) => {
      await col(A).insertOne({ tag: "iso" }, { session: session! });
      outsideSaw = await col(A).findOne({ tag: "iso" }); // بدون Session
      insideSaw = await col(A).findOne({ tag: "iso" }, { session: session! });
    });
    expect(outsideSaw).toBeNull();
    expect(insideSaw).not.toBeNull();
    expect(await col(A).countDocuments({ tag: "iso" })).toBe(1); // بعد از Commit دیده می‌شود
  });

  it("خطا در میانه کار: Rollback واقعی و هیچ اثر ناقصی نمی‌ماند", async () => {
    const before = await txStats();
    await expect(
      runInTransaction(async (session) => {
        await col(A).insertOne({ tag: "boom" }, { session: session! });
        await col(B).insertOne({ k: "boom" }, { session: session! });
        throw new Error("simulated failure");
      }),
    ).rejects.toThrow("simulated failure");
    expect(await col(A).countDocuments({ tag: "boom" })).toBe(0);
    expect(await col(B).countDocuments({ k: "boom" })).toBe(0);
    const after = await txStats();
    expect(after.aborted).toBeGreaterThan(before.aborted);
  });

  it("خطای دیتابیس (کلید تکراری) در مرحله دوم، مرحله اول را هم برمی‌گرداند", async () => {
    await col(B).insertOne({ k: "dup" }); // بیرون از Transaction
    await expect(
      runInTransaction(async (session) => {
        await col(A).insertOne({ tag: "dup-first" }, { session: session! });
        await col(B).insertOne({ k: "dup" }, { session: session! }); // E11000
      }),
    ).rejects.toMatchObject({ code: 11000 });
    expect(await col(A).countDocuments({ tag: "dup-first" })).toBe(0);
    expect(await col(B).countDocuments({ k: "dup" })).toBe(1);
  });
});

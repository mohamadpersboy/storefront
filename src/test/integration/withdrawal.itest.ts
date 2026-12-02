import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { Wallet } from "@/models/Wallet";
import { WalletTransaction } from "@/models/WalletTransaction";
import { WithdrawalRequest } from "@/models/WithdrawalRequest";
import { adjustWalletBalance, getOrCreateWallet, WalletAdjustmentError } from "@/lib/wallet/wallet-service";
import { createWithdrawal, withdrawalDebitKey } from "@/lib/wallet/create-withdrawal";
import { txStats } from "./tx-stats";

/**
 * Phase 6 — برداشت روی Replica Set واقعی. ریسک پذیرفته‌شده Phase 5 («کرش بین کسر و ثبت
 * درخواست») دوباره سنجیده می‌شود: کسر و ساخت درخواست در یک Transaction واقعی‌اند، پس
 * شکست یا مرگ پروسه در میانه، هیچ اثر ناقصی نمی‌گذارد.
 */
const newId = () => new mongoose.Types.ObjectId().toString();
const users: string[] = [];
const destination = { ownerName: "علی", cardNumber: "6037990000000000", iban: null };

async function fundedUser(balance = 100_000) {
  const id = newId();
  users.push(id);
  await getOrCreateWallet(id);
  await adjustWalletBalance({ userId: id, type: "credit", amount: balance, reason: "seed", performedBy: id, idempotencyKey: `seed:${id}` });
  return id;
}
const balanceOf = async (u: string) => (await Wallet.findOne({ user: u }).lean())!.balance;
const keysOf = async (u: string) => ((await Wallet.findOne({ user: u }).lean())!.appliedOperationKeys ?? []) as string[];

beforeAll(async () => {
  await connectToDatabase();
  await Wallet.syncIndexes();
  await WalletTransaction.syncIndexes();
  await WithdrawalRequest.syncIndexes();
});
afterAll(async () => {
  await Wallet.deleteMany({ user: { $in: users } });
  await WalletTransaction.deleteMany({ user: { $in: users } });
  await WithdrawalRequest.deleteMany({ user: { $in: users } });
  await mongoose.disconnect();
});

describe("Mongo واقعی: ثبت برداشت", () => {
  it("1: موفق ← یک Transaction واقعی Commit می‌شود؛ کسر، درخواست و کلید یکتا با هم", async () => {
    const u = await fundedUser();
    const before = await txStats();
    const w = await createWithdrawal({ userId: u, amount: 60_000, destination });
    expect(await balanceOf(u)).toBe(40_000);
    expect(await WithdrawalRequest.countDocuments({ user: u })).toBe(1);
    const debit = await WalletTransaction.findOne({ user: u, type: "debit" }).lean();
    expect(debit?.idempotencyKey).toBe(withdrawalDebitKey(w.id));
    expect((await txStats()).committed).toBeGreaterThan(before.committed);
  });

  it("2: موجودی ناکافی ← WalletAdjustmentError، بدون هیچ اثری", async () => {
    const u = await fundedUser(10_000);
    await expect(createWithdrawal({ userId: u, amount: 60_000, destination })).rejects.toBeInstanceOf(WalletAdjustmentError);
    expect(await balanceOf(u)).toBe(10_000);
    expect(await WithdrawalRequest.countDocuments({ user: u })).toBe(0);
  });

  it("3: خطای واقعی ساخت درخواست (ValidationError) بعد از کسر ← Rollback کامل، بدون کسر ماندگار", async () => {
    const u = await fundedUser();
    const before = await txStats();
    await expect(
      createWithdrawal({ userId: u, amount: 60_000, destination: { ownerName: "", cardNumber: null, iban: null } }),
    ).rejects.toMatchObject({ name: "ValidationError" });
    expect(await balanceOf(u)).toBe(100_000);
    expect(await WithdrawalRequest.countDocuments({ user: u })).toBe(0);
    expect(await WalletTransaction.countDocuments({ user: u, type: "debit" })).toBe(0);
    expect((await keysOf(u)).filter((k) => k.startsWith("withdrawal-"))).toEqual([]);
    expect((await txStats()).aborted).toBeGreaterThan(before.aborted);
  });

  it("4: خطای دلخواه در لحظه ساخت درخواست (بعد از کسر) ← Rollback کامل و استرداد جداگانه لازم نیست", async () => {
    const u = await fundedUser();
    const spy = vi.spyOn(WithdrawalRequest, "create").mockRejectedValueOnce(new Error("db down"));
    await expect(createWithdrawal({ userId: u, amount: 60_000, destination })).rejects.toThrow("db down");
    spy.mockRestore();
    expect(await balanceOf(u)).toBe(100_000);
    expect(await WalletTransaction.countDocuments({ user: u, type: { $in: ["debit", "credit"] }, idempotencyKey: /^withdrawal-/ })).toBe(0);
    expect(await WithdrawalRequest.countDocuments({ user: u })).toBe(0);
  });

  it("5: Transaction رهاشده (شبیه‌سازی کرش: کسر انجام شد، Commit نشد) ← هیچ اثری دیده نمی‌شود", async () => {
    const u = await fundedUser();
    const session = await mongoose.startSession();
    session.startTransaction();
    await adjustWalletBalance({ userId: u, type: "debit", amount: 60_000, reason: "x", performedBy: u, idempotencyKey: `withdrawal-debit:${newId()}`, session });
    expect(await balanceOf(u)).toBe(100_000); // بیرون از Session دیده نمی‌شود (Isolation)
    await session.endSession(); // بدون Commit = Abort
    expect(await balanceOf(u)).toBe(100_000);
    expect(await WalletTransaction.countDocuments({ user: u, type: "debit" })).toBe(0);
    expect((await keysOf(u)).filter((k) => k.startsWith("withdrawal-"))).toEqual([]);
  });

  it("6: kill -9 واقعی پروسه وسط Transaction ← کسر و درخواست هرگز ماندگار نمی‌شوند", async () => {
    const u = await fundedUser();
    const wallet = (await Wallet.findOne({ user: u }).lean())!;
    const require_ = createRequire(path.join(process.cwd(), "package.json"));
    const driverPath = require_.resolve("mongodb");
    const script = path.join(os.tmpdir(), `crash-child-${process.pid}.cjs`);
    fs.writeFileSync(
      script,
      `const { MongoClient, ObjectId } = require(process.env.DRIVER);
(async () => {
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const s = c.startSession();
  s.startTransaction();
  const db = c.db();
  await db.collection("wallets").updateOne({ _id: new ObjectId(process.env.WALLET_ID) }, { $inc: { balance: -60000 } }, { session: s });
  await db.collection("withdrawalrequests").insertOne({ crashProbe: true, user: new ObjectId(process.env.USER_ID), amount: 60000 }, { session: s });
  console.log("READY");
  setInterval(() => {}, 1000);
})().catch((e) => { console.error(e); process.exit(2); });`,
    );
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, DRIVER: driverPath, WALLET_ID: String(wallet._id), USER_ID: u },
      stdio: ["ignore", "pipe", "inherit"],
    });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("child never became READY")), 20_000);
      child.stdout.on("data", (d) => {
        if (String(d).includes("READY")) {
          clearTimeout(t);
          resolve();
        }
      });
      child.on("exit", (code) => reject(new Error(`child exited early (${code})`)));
    });
    child.removeAllListeners("exit");
    child.kill("SIGKILL");
    await new Promise((r) => child.once("exit", r));
    fs.rmSync(script, { force: true });

    // بعد از مرگ پروسه، هیچ کسر یا درخواست ماندگاری دیده نمی‌شود (Transaction هرگز Commit نشد).
    expect(await balanceOf(u)).toBe(100_000);
    expect(await WithdrawalRequest.countDocuments({ user: u })).toBe(0);
    // نکته: Transaction معلق تا سقف `transactionLifetimeLimitSeconds` قفل نوشتن همین سند را نگه می‌دارد
    // (ریسک در دسترس‌پذیری، نه صحت داده). این کیف پول عمداً در پاک‌سازی نیست.
    users.splice(users.indexOf(u), 1);
  });
});

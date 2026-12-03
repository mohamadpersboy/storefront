import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { Payment } from "@/models/Payment";
import { WalletTopup } from "@/models/WalletTopup";
import { Order } from "@/models/Order";
import { User } from "@/models/User";
import { listManualReviews } from "@/lib/reconciliation/manual-review";

/**
 * Phase 6.1 — نمای فقط‌خواندنی D4 روی Mongo واقعی (Regex، `$not`، Sort، Count، Limit).
 * در فاز ۵.۱ این‌ها فقط روی Fake Store ثابت شده بودند. رکوردها خام (بدون Validation) درج می‌شوند و فقط با شناسه‌های
 * همین تست بررسی می‌شوند؛ پاک‌سازی در پایان.
 */
const oid = () => new mongoose.Types.ObjectId();
const T = (iso: string) => new Date(iso);
const RECEIPT = "manual_review_required: digital_receipt_already_used";
const UNCONFIRMED = "manual_review_required: gateway_reported_failure_unconfirmed (code -50: pending)";
const TOO_OLD = "manual_review_required: unverified_after_max_age";

const ids = { o1: oid(), o2: oid(), u1: oid(), u2: oid(), p1: oid(), p2: oid(), p3: oid(), p4: oid(), p5: oid(), p6: oid(), t1: oid(), t2: oid(), t3: oid(), t4: oid() };
const mine = new Set(Object.values(ids).map(String));

beforeAll(async () => {
  await connectToDatabase();
  await Order.collection.insertMany([{ _id: ids.o1, orderNumber: 91001 }, { _id: ids.o2, orderNumber: 91002 }]);
  await User.collection.insertMany([
    { _id: ids.u1, fullName: "علی", phoneNumber: "09120000001" },
    { _id: ids.u2, fullName: null, phoneNumber: "09120000002" },
  ]);
  const base = { walletAmount: 0, provider: "zarinpal", method: "zarinpal", status: "pending", createdAt: T("2026-11-28T00:00:00Z") };
  await Payment.collection.insertMany([
    { ...base, _id: ids.p1, authority: "MR-p1-"+String(ids.p1), order: ids.o1, amount: 1_000_000, walletAmount: 200_000, reconciliationNote: RECEIPT, needsManualReview: true, updatedAt: T("2026-11-30T10:00:00Z") },
    { ...base, _id: ids.p2, authority: "MR-p2-"+String(ids.p2), order: ids.o2, amount: 750_000, reconciliationNote: UNCONFIRMED, needsManualReview: true, updatedAt: T("2026-11-30T09:00:00Z") },
    { ...base, _id: ids.p3, authority: "MR-p3-"+String(ids.p3), order: ids.o1, amount: 5, reconciliationNote: UNCONFIRMED, needsManualReview: false, updatedAt: T("2026-11-01T00:00:00Z") },
    { ...base, _id: ids.p4, authority: "MR-p4-"+String(ids.p4), order: ids.o1, amount: 6, reconciliationNote: null, needsManualReview: false, updatedAt: T("2026-11-01T00:00:00Z") },
    { ...base, _id: ids.p5, authority: "MR-p5-"+String(ids.p5), order: ids.o2, amount: 321_000, reconciliationNote: null, needsManualReview: true, updatedAt: T("2026-11-20T00:00:00Z") },
    { ...base, _id: ids.p6, authority: "MR-p6-"+String(ids.p6), order: ids.o2, amount: 77_000, needsManualReview: true, updatedAt: T("2026-11-19T00:00:00Z") }, // یادداشت اصلاً وجود ندارد
  ]);
  const tbase = { status: "pending", refId: null, createdAt: T("2026-11-29T00:00:00Z") };
  await WalletTopup.collection.insertMany([
    { ...tbase, _id: ids.t1, authority: "MR-t1-"+String(ids.t1), user: ids.u1, amount: 500_000, provider: "sepehr", reconciliationNote: RECEIPT, needsManualReview: true, updatedAt: T("2026-11-30T08:00:00Z") },
    { ...tbase, _id: ids.t2, authority: "MR-t2-"+String(ids.t2), user: ids.u2, amount: 250_000, reconciliationNote: UNCONFIRMED, needsManualReview: true, reconcileAttempts: 2, updatedAt: T("2026-11-30T07:00:00Z") },
    { ...tbase, _id: ids.t3, authority: "MR-t3-"+String(ids.t3), user: ids.u1, amount: 100_000, reconciliationNote: TOO_OLD, needsManualReview: true, reconcileAttempts: 3, updatedAt: T("2026-11-30T06:00:00Z") },
    { ...tbase, _id: ids.t4, authority: "MR-t4-"+String(ids.t4), user: ids.u1, amount: 9, reconciliationNote: UNCONFIRMED, needsManualReview: false, updatedAt: T("2026-11-01T00:00:00Z") },
  ]);
});
afterAll(async () => {
  const del = (c: { deleteMany: (f: object) => Promise<unknown> }) => c.deleteMany({ _id: { $in: Object.values(ids) } });
  await Promise.all([del(Payment.collection), del(WalletTopup.collection), del(Order.collection), del(User.collection)]);
  await mongoose.disconnect();
});

const all = async (q: Partial<Parameters<typeof listManualReviews>[0]> = {}) => {
  const r = await listManualReviews({ page: 1, pageSize: 50, ...q });
  return { ...r, items: r.items.filter((i) => mine.has(i.id)) };
};

describe("D4 روی Mongo واقعی", () => {
  it("1: هر پنج منبع دیده می‌شوند، رکوردهای حل‌شده نه", async () => {
    const r = await all();
    const keys = r.items.map((i) => i.sourceKey);
    for (const k of ["payment:digital_receipt_already_used", "payment:gateway_reported_failure_unconfirmed", "topup:digital_receipt_already_used", "topup:gateway_reported_failure_unconfirmed", "topup:unverified_after_max_age"]) {
      expect(keys.filter((x) => x === k)).toHaveLength(1);
    }
    expect(r.items.map((i) => i.id)).not.toContain(String(ids.p3));
    expect(r.items.map((i) => i.id)).not.toContain(String(ids.t4));
  });

  it("2: فیلتر «other» با $not روی Mongo واقعی: یادداشت null و یادداشت غایب هم دیده می‌شوند", async () => {
    const r = await all({ reason: "other" });
    expect(r.items.map((i) => i.id).sort()).toEqual([String(ids.p5), String(ids.p6)].sort());
  });

  it("3: فیلتر دلیل (Regex لنگردار) و نوع", async () => {
    expect((await all({ reason: "digital_receipt_already_used" })).items.map((i) => i.id).sort()).toEqual([String(ids.p1), String(ids.t1)].sort());
    expect((await all({ reason: "unverified_after_max_age" })).items.map((i) => i.id)).toEqual([String(ids.t3)]);
    expect((await all({ kind: "topup" })).items.map((i) => i.id).sort()).toEqual([String(ids.t1), String(ids.t2), String(ids.t3)].sort());
  });

  it("4: ترتیب (آخرین تغییر، جدید اول) و مجموع‌ها", async () => {
    const r = await all();
    expect(r.items.map((i) => i.id)).toEqual([ids.p1, ids.p2, ids.t1, ids.t2, ids.t3, ids.p5, ids.p6].map(String));
    expect(r.total).toBeGreaterThanOrEqual(7);
  });

  it("5: شماره سفارش و کاربر از کالکشن‌های دیگر پر می‌شوند؛ فیلد حساس نمی‌آید", async () => {
    const r = await all();
    const p1 = r.items.find((i) => i.id === String(ids.p1))!;
    expect(p1.order).toEqual({ id: String(ids.o1), orderNumber: 91001 });
    expect(r.items.find((i) => i.id === String(ids.t1))!.user).toMatchObject({ phoneNumber: "09120000001" });
    expect(JSON.stringify(r)).not.toMatch(/cardPan|gatewayToken|processingToken/);
  });

  it("6: خلاصه شمارش هر پنج منبع روی Mongo واقعی", async () => {
    const { summary } = await listManualReviews({ page: 1, pageSize: 1 });
    const c = (k: string, r: string) => summary.find((s) => s.kind === k && s.reason === r)!.count;
    for (const [k, r] of [["payment", "digital_receipt_already_used"], ["payment", "gateway_reported_failure_unconfirmed"], ["topup", "digital_receipt_already_used"], ["topup", "gateway_reported_failure_unconfirmed"], ["topup", "unverified_after_max_age"]] as const) {
      expect(c(k, r)).toBeGreaterThanOrEqual(1);
    }
    expect(c("payment", "other")).toBeGreaterThanOrEqual(2);
  });
});

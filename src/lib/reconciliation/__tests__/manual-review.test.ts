/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phase 5.1 / D4 — نمای فقط‌خواندنی «نیازمند بررسی دستی».
 * Fake Store در حافظه؛ فقط منطق Query/نمایش/دسترسی را اثبات می‌کند، نه رفتار واقعی Mongo
 * (Index، Regex روی Mongo واقعی: NOT VERIFIED تا اجرای Integration/دستی).
 * رکوردها دقیقاً با شکل و رشته‌هایی ساخته شده‌اند که پنج تولیدکننده واقعی می‌نویسند؛
 * تست «Drift» ثابت می‌کند آن رشته‌ها هنوز در همان فایل‌های تولیدکننده هستند.
 */
const { db, WRITE_METHODS } = vi.hoisted(() => ({
  db: {
    payments: [] as any[],
    topups: [] as any[],
    orders: [] as any[],
    users: [] as any[],
    writes: [] as string[],
    viewer: null as null | { role: string },
  },
  WRITE_METHODS: [
    "create", "insertMany", "updateOne", "updateMany", "findOneAndUpdate", "findByIdAndUpdate",
    "replaceOne", "deleteOne", "deleteMany", "findOneAndDelete", "findByIdAndDelete", "bulkWrite",
    "findOneAndReplace", "save",
  ],
}));

function matches(row: any, f: any): boolean {
  if (f.needsManualReview !== undefined && row.needsManualReview !== f.needsManualReview) return false;
  if (f._id?.$in && !f._id.$in.map(String).includes(String(row._id))) return false;
  if (f.reconciliationNote !== undefined) {
    const note = row.reconciliationNote;
    const c = f.reconciliationNote;
    if (c instanceof RegExp) {
      if (!(typeof note === "string" && c.test(note))) return false;
    } else if (c?.$not instanceof RegExp) {
      if (typeof note === "string" && c.$not.test(note)) return false;
    }
  }
  return true;
}

function fakeModel(rows: () => any[]) {
  const base: any = {
    find: (f: any) => {
      let out = rows().filter((r) => matches(r, f));
      const q: any = {
        sort: () => {
          out = [...out].sort(
            (a, b) =>
              new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime() ||
              String(b._id).localeCompare(String(a._id)),
          );
          return q;
        },
        limit: (n: number) => {
          out = out.slice(0, n);
          return q;
        },
        select: (spec: string) => {
          const keep = new Set(spec.split(/\s+/).filter(Boolean));
          out = out.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k === "_id" || keep.has(k))));
          return q;
        },
        lean: async () => out.map((r) => ({ ...r })),
      };
      return q;
    },
    countDocuments: async (f: any) => rows().filter((r) => matches(r, f)).length,
  };
  return new Proxy(base, {
    get(t, prop: string) {
      if (WRITE_METHODS.includes(prop)) {
        return () => {
          db.writes.push(prop);
          throw new Error(`write attempted: ${prop}`);
        };
      }
      return t[prop];
    },
  });
}

vi.mock("@/lib/db/connect", () => ({ connectToDatabase: async () => undefined }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => db.viewer }));
vi.mock("@/models/Payment", () => ({ Payment: fakeModel(() => db.payments) }));
vi.mock("@/models/WalletTopup", () => ({ WalletTopup: fakeModel(() => db.topups) }));
vi.mock("@/models/Order", () => ({
  INCLUDE_UNREGISTERED: { includeUnregistered: true }, Order: fakeModel(() => db.orders) }));
vi.mock("@/models/User", () => ({ User: fakeModel(() => db.users) }));

import * as route from "@/app/api/v1/reconciliation/manual-review/route";
import { NextRequest } from "next/server";

const T = (iso: string) => new Date(iso);
const RECEIPT = "manual_review_required: digital_receipt_already_used";
const UNCONFIRMED = "manual_review_required: gateway_reported_failure_unconfirmed (code -50: pending)";
const TOO_OLD = "manual_review_required: unverified_after_max_age";
const SENSITIVE = { cardPan: "603799******1234", gatewayToken: "GW-SECRET-TOKEN", processingToken: "PROC-SECRET" };

function seed() {
  db.orders = [{ _id: "o1", orderNumber: 1001 }, { _id: "o2", orderNumber: 1002 }];
  db.users = [
    { _id: "u1", fullName: "علی", phoneNumber: "09121111111" },
    { _id: "u2", fullName: null, phoneNumber: "09122222222" },
  ];
  db.payments = [
    // ۱) payment — رسید دیجیتال تکراری (process-gateway-callback)
    { _id: "p1", order: "o1", amount: 1_000_000, walletAmount: 200_000, provider: "sepehr", method: "sepehr", status: "pending", authority: "AUTH-P1", refId: null, digitalReceipt: "rcpt-p1", failureReason: null, reconciliationNote: RECEIPT, needsManualReview: true, createdAt: T("2026-11-28T08:00:00Z"), updatedAt: T("2026-11-30T10:00:00Z"), ...SENSITIVE },
    // ۲) payment — خطای تأییدنشده درگاه (process-gateway-callback)
    { _id: "p2", order: "o2", amount: 750_000, walletAmount: 0, provider: "zarinpal", method: "zarinpal", status: "pending", authority: "AUTH-P2", refId: null, digitalReceipt: null, failureReason: null, reconciliationNote: UNCONFIRMED, needsManualReview: true, createdAt: T("2026-11-28T09:00:00Z"), updatedAt: T("2026-11-30T09:00:00Z"), ...SENSITIVE },
    // حل‌شده (علامت false) → نباید دیده شود
    { _id: "p3", order: "o1", amount: 5, walletAmount: 0, provider: "zarinpal", method: "zarinpal", status: "paid", authority: "AUTH-P3", reconciliationNote: UNCONFIRMED, needsManualReview: false, createdAt: T("2026-11-01T00:00:00Z"), updatedAt: T("2026-11-01T00:00:00Z") },
    { _id: "p4", order: "o1", amount: 6, walletAmount: 0, provider: "zarinpal", method: "zarinpal", status: "paid", authority: "AUTH-P4", reconciliationNote: null, needsManualReview: false, createdAt: T("2026-11-01T00:00:00Z"), updatedAt: T("2026-11-01T00:00:00Z") },
    // علامت‌خورده با دلیل ثبت‌نشده → «other»، پنهان نمی‌ماند
    { _id: "p5", order: "o2", amount: 321_000, walletAmount: 0, provider: "zarinpal", method: "zarinpal", status: "pending", authority: "AUTH-P5", reconciliationNote: null, needsManualReview: true, createdAt: T("2026-11-20T00:00:00Z"), updatedAt: T("2026-11-20T00:00:00Z") },
  ];
  db.topups = [
    // ۳) topup — رسید دیجیتال تکراری (process-topup-callback)
    { _id: "t1", user: "u1", amount: 500_000, status: "pending", provider: "sepehr", authority: "AUTH-T1", refId: null, digitalReceipt: "rcpt-t1", failureReason: null, reconciliationNote: RECEIPT, needsManualReview: true, lastReconcileAt: null, reconcileAttempts: 0, createdAt: T("2026-11-29T08:00:00Z"), updatedAt: T("2026-11-30T08:00:00Z"), ...SENSITIVE },
    // ۴) topup — خطای تأییدنشده درگاه (process-topup-callback)
    { _id: "t2", user: "u2", amount: 250_000, status: "pending", provider: "zarinpal", authority: "AUTH-T2", refId: null, digitalReceipt: null, failureReason: null, reconciliationNote: UNCONFIRMED, needsManualReview: true, lastReconcileAt: T("2026-11-30T07:00:00Z"), reconcileAttempts: 2, createdAt: T("2026-11-29T09:00:00Z"), updatedAt: T("2026-11-30T07:00:00Z"), ...SENSITIVE },
    // ۵) topup — خیلی قدیمی، بدون Verify (reconcile-topups) — بدون فیلد provider (رکورد قدیمی)
    { _id: "t3", user: "u1", amount: 100_000, status: "pending", authority: "AUTH-T3", refId: null, digitalReceipt: null, failureReason: null, reconciliationNote: TOO_OLD, needsManualReview: true, lastReconcileAt: null, reconcileAttempts: 3, createdAt: T("2026-10-01T00:00:00Z"), updatedAt: T("2026-11-30T06:00:00Z") },
    { _id: "t4", user: "u1", amount: 9, status: "paid", provider: "zarinpal", authority: "AUTH-T4", reconciliationNote: UNCONFIRMED, needsManualReview: false, createdAt: T("2026-11-01T00:00:00Z"), updatedAt: T("2026-11-01T00:00:00Z") },
  ];
}

const get = (qs = "") => route.GET(new NextRequest(`http://localhost/api/v1/reconciliation/manual-review${qs}`));
const json = async (qs = "") => (await get(qs)).json();

beforeEach(() => {
  seed();
  db.writes.length = 0;
  db.viewer = { role: "admin" };
});

describe("D4 — هر پنج منبع در رابط قابل مشاهده است", () => {
  it("1: هر پنج sourceKey در پاسخ هست و هر کدام دقیقاً یک رکورد", async () => {
    const body = await json("?pageSize=50");
    const keys = body.data.items.map((i: any) => i.sourceKey);
    for (const k of [
      "payment:digital_receipt_already_used",
      "payment:gateway_reported_failure_unconfirmed",
      "topup:digital_receipt_already_used",
      "topup:gateway_reported_failure_unconfirmed",
      "topup:unverified_after_max_age",
    ]) {
      expect(keys.filter((x: string) => x === k)).toHaveLength(1);
    }
  });

  it("2: خلاصه، شمارش هر پنج منبع را نشان می‌دهد", async () => {
    const { summary } = (await json()).data;
    const c = (kind: string, reason: string) => summary.find((s: any) => s.kind === kind && s.reason === reason)?.count;
    expect(c("payment", "digital_receipt_already_used")).toBe(1);
    expect(c("payment", "gateway_reported_failure_unconfirmed")).toBe(1);
    expect(c("topup", "digital_receipt_already_used")).toBe(1);
    expect(c("topup", "gateway_reported_failure_unconfirmed")).toBe(1);
    expect(c("topup", "unverified_after_max_age")).toBe(1);
    expect(c("payment", "other")).toBe(1);
    expect(c("topup", "other")).toBe(0);
  });

  it("3: ۱ payment/رسید تکراری — مبلغ، سهم کیف پول، شماره سفارش، رسید، شناسه درگاه، یادداشت", async () => {
    const it = (await json("?pageSize=50")).data.items.find((i: any) => i.id === "p1");
    expect(it).toMatchObject({
      kind: "payment", reason: "digital_receipt_already_used", amount: 1_000_000, walletAmount: 200_000,
      provider: "sepehr", authority: "AUTH-P1", digitalReceipt: "rcpt-p1", note: RECEIPT,
      order: { id: "o1", orderNumber: 1001 }, user: null, reconcileAttempts: null,
    });
    expect(it.reasonLabel.length).toBeGreaterThan(3);
  });

  it("4: ۲ payment/خطای تأییدنشده — کد خطا در یادداشت و شماره سفارش", async () => {
    const it = (await json("?pageSize=50")).data.items.find((i: any) => i.id === "p2");
    expect(it).toMatchObject({ kind: "payment", reason: "gateway_reported_failure_unconfirmed", amount: 750_000, order: { id: "o2", orderNumber: 1002 } });
    expect(it.note).toContain("code -50");
  });

  it("5: ۳ topup/رسید تکراری — کاربر (نام و موبایل) و رسید", async () => {
    const it = (await json("?pageSize=50")).data.items.find((i: any) => i.id === "t1");
    expect(it).toMatchObject({
      kind: "topup", reason: "digital_receipt_already_used", amount: 500_000, walletAmount: null,
      provider: "sepehr", digitalReceipt: "rcpt-t1", order: null,
      user: { id: "u1", fullName: "علی", phoneNumber: "09121111111" },
    });
  });

  it("6: ۴ topup/خطای تأییدنشده — تعداد تلاش و آخرین بررسی خودکار", async () => {
    const it = (await json("?pageSize=50")).data.items.find((i: any) => i.id === "t2");
    expect(it).toMatchObject({ kind: "topup", reason: "gateway_reported_failure_unconfirmed", reconcileAttempts: 2, user: { phoneNumber: "09122222222" } });
    expect(it.lastReconcileAt).toBeTruthy();
  });

  it("7: ۵ topup/قدیمی بدون Verify — بدون فیلد provider = زرین‌پال", async () => {
    const it = (await json("?pageSize=50")).data.items.find((i: any) => i.id === "t3");
    expect(it).toMatchObject({ kind: "topup", reason: "unverified_after_max_age", amount: 100_000, provider: "zarinpal", reconcileAttempts: 3 });
  });

  it("8: رکورد علامت‌خورده با دلیل ناشناخته هم دیده می‌شود (other)", async () => {
    const it = (await json("?pageSize=50")).data.items.find((i: any) => i.id === "p5");
    expect(it).toMatchObject({ reason: "other", sourceKey: "payment:other", note: null });
  });

  it("9: رکوردهای حل‌شده (needsManualReview=false) در فهرست نیستند", async () => {
    const ids = (await json("?pageSize=50")).data.items.map((i: any) => i.id);
    for (const id of ["p3", "p4", "t4"]) expect(ids).not.toContain(id);
    expect(ids).toHaveLength(6);
  });

  it("10: فیلدهای حساس هرگز در پاسخ نیستند (cardPan، gatewayToken، processingToken)", async () => {
    const raw = JSON.stringify(await json("?pageSize=50"));
    expect(raw).not.toContain("603799");
    expect(raw).not.toContain("GW-SECRET-TOKEN");
    expect(raw).not.toContain("PROC-SECRET");
  });
});

describe("D4 — فیلتر و صفحه‌بندی", () => {
  it("11: فیلتر kind", async () => {
    const t = (await json("?kind=topup&pageSize=50")).data.items;
    expect(t.map((i: any) => i.id).sort()).toEqual(["t1", "t2", "t3"]);
    const p = (await json("?kind=payment&pageSize=50")).data.items;
    expect(p.map((i: any) => i.id).sort()).toEqual(["p1", "p2", "p5"]);
  });

  it("12: فیلتر reason (شناخته‌شده و other)", async () => {
    const r1 = (await json("?reason=digital_receipt_already_used&pageSize=50")).data.items.map((i: any) => i.id).sort();
    expect(r1).toEqual(["p1", "t1"]);
    const r2 = (await json("?reason=unverified_after_max_age&pageSize=50")).data.items.map((i: any) => i.id);
    expect(r2).toEqual(["t3"]);
    const r3 = (await json("?reason=other&pageSize=50")).data.items.map((i: any) => i.id);
    expect(r3).toEqual(["p5"]);
  });

  it("13: ترکیب kind و reason", async () => {
    const ids = (await json("?kind=payment&reason=gateway_reported_failure_unconfirmed")).data.items.map((i: any) => i.id);
    expect(ids).toEqual(["p2"]);
    expect((await json("?kind=payment&reason=unverified_after_max_age")).data.items).toEqual([]);
  });

  it("14: صفحه‌بندی دو کالکشن ادغام‌شده و مرتب بر اساس آخرین تغییر (جدید اول)", async () => {
    const all = (await json("?pageSize=50")).data.items.map((i: any) => i.id);
    expect(all).toEqual(["p1", "p2", "t1", "t2", "t3", "p5"]);
    const page1 = await json("?pageSize=4&page=1");
    const page2 = await json("?pageSize=4&page=2");
    expect(page1.data.items.map((i: any) => i.id)).toEqual(["p1", "p2", "t1", "t2"]);
    expect(page2.data.items.map((i: any) => i.id)).toEqual(["t3", "p5"]);
    expect(page1.pagination).toMatchObject({ totalDocs: 6, totalPages: 2, page: 1, limit: 4, hasNextPage: true, hasPrevPage: false });
    expect(page2.pagination).toMatchObject({ page: 2, hasNextPage: false, hasPrevPage: true });
  });

  it("15: پارامتر نامعتبر یا صفحه خیلی عمیق ← ۴۲۲", async () => {
    for (const qs of ["?page=0", "?pageSize=999", "?kind=wallet", "?reason=drop", "?page=500&pageSize=50"]) {
      expect((await get(qs)).status).toBe(422);
    }
  });
});

describe("D4 — دسترسی فقط برای ادمین‌های مجاز", () => {
  it("16: بدون ورود ← ۴۰۱", async () => {
    db.viewer = null;
    expect((await get()).status).toBe(401);
  });

  it.each(["customer", "staff"])("17: نقش %s ← ۴۰۳", async (role) => {
    db.viewer = { role };
    const res = await get();
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toContain("AUTH-P1");
  });

  it.each(["admin", "super_admin"])("18: نقش %s ← ۲۰۰", async (role) => {
    db.viewer = { role };
    expect((await get()).status).toBe(200);
  });
});

describe("D4 — پنج تولیدکننده واقعی هنوز همان رشته‌ها را می‌نویسند (Drift)", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  const near = (src: string, needle: string) => {
    const i = src.indexOf(needle);
    return i >= 0 && src.slice(Math.max(0, i - 400), i + 400).includes("needsManualReview: true");
  };
  const gw = read("src/lib/payment/process-gateway-callback.ts");
  const tc = read("src/lib/wallet/process-topup-callback.ts");
  const rc = read("src/lib/wallet/reconcile-topups.ts");

  it("19: ۱ payment/receipt", () => expect(near(gw, "manual_review_required: digital_receipt_already_used")).toBe(true));
  it("20: ۲ payment/unconfirmed", () => expect(near(gw, "manual_review_required: gateway_reported_failure_unconfirmed")).toBe(true));
  it("21: ۳ topup/receipt", () => expect(near(tc, "manual_review_required: digital_receipt_already_used")).toBe(true));
  it("22: ۴ topup/unconfirmed", () => expect(near(tc, "manual_review_required: gateway_reported_failure_unconfirmed")).toBe(true));
  it("23: ۵ topup/too-old", () => {
    expect(rc).toContain('"manual_review_required: unverified_after_max_age"');
    expect(rc).toMatch(/needsManualReview:\s*true,\s*reconciliationNote:\s*MANUAL_REVIEW_NOTE_TOO_OLD/);
  });
  it("24: پیشوند مشترک یادداشت‌ها با ثابت نما یکی است", async () => {
    const { MANUAL_REVIEW_NOTE_PREFIX } = await import("@/lib/reconciliation/manual-review");
    expect(MANUAL_REVIEW_NOTE_PREFIX).toBe("manual_review_required: ");
  });
});

describe("D4 — فقط‌خواندنی (رفتار اجرا)", () => {
  it("25: Route فقط GET صادر می‌کند", () => {
    const exported = Object.keys(route).filter((k) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k));
    expect(exported).toEqual(["GET"]);
  });

  it("26: چند درخواست مختلف، هیچ نوشتنی روی کالکشن‌ها انجام نمی‌دهد و داده تغییر نمی‌کند", async () => {
    const snapshot = JSON.stringify({ p: db.payments, t: db.topups, o: db.orders, u: db.users });
    for (const qs of ["", "?kind=topup", "?reason=other", "?pageSize=2&page=2", "?page=0"]) {
      await get(qs);
    }
    db.viewer = { role: "staff" };
    await get();
    db.viewer = null;
    await get();
    expect(db.writes).toEqual([]);
    expect(JSON.stringify({ p: db.payments, t: db.topups, o: db.orders, u: db.users })).toBe(snapshot);
  });
});

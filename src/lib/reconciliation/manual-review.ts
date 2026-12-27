import { Payment } from "@/models/Payment";
import { WalletTopup } from "@/models/WalletTopup";
import { INCLUDE_UNREGISTERED, Order } from "@/models/Order";
import { User } from "@/models/User";

/**
 * نمای «نیازمند بررسی دستی» (Phase 5.1 / D4) — **فقط‌خواندنی**.
 *
 * این ماژول هرگز چیزی در دیتابیس نمی‌نویسد (فقط `find`/`countDocuments`). هیچ تابعی برای
 * تأیید، استرداد، تغییر وضعیت، حذف یا اجرای دوباره عملیات مالی در آن نیست؛ تست
 * `manual-review-readonly.test.ts` نبود هر عملیات نوشتن را در همین فایل و Route اثبات می‌کند.
 *
 * منبع‌ها: `needsManualReview: true` در دو کالکشن، با پنج محل ثبت (دلیل در `reconciliationNote`):
 *  1. payment  — `process-gateway-callback`: رسید دیجیتال تکراری
 *  2. payment  — `process-gateway-callback`: خطای تأییدنشده درگاه
 *  3. topup    — `process-topup-callback`: رسید دیجیتال تکراری
 *  4. topup    — `process-topup-callback`: خطای تأییدنشده درگاه
 *  5. topup    — `reconcile-topups` (Cron): بدون Verify بعد از سقف سن
 * هر رکورد با دلیل ناشناخته (`other`) هم نمایش داده می‌شود تا هیچ رکوردی پنهان نماند.
 */

export const MANUAL_REVIEW_KINDS = ["payment", "topup"] as const;
export type ManualReviewKind = (typeof MANUAL_REVIEW_KINDS)[number];

export const MANUAL_REVIEW_REASONS = [
  "digital_receipt_already_used",
  "gateway_reported_failure_unconfirmed",
  "unverified_after_max_age",
] as const;
export type KnownManualReviewReason = (typeof MANUAL_REVIEW_REASONS)[number];
export type ManualReviewReason = KnownManualReviewReason | "other";
export const MANUAL_REVIEW_FILTER_REASONS: readonly ManualReviewReason[] = [...MANUAL_REVIEW_REASONS, "other"];

/** پیشوند یکسان یادداشت‌هایی که تولیدکننده‌ها می‌نویسند (`reconciliationNote`). */
export const MANUAL_REVIEW_NOTE_PREFIX = "manual_review_required: ";

export const KIND_LABELS: Record<ManualReviewKind, string> = {
  payment: "پرداخت سفارش",
  topup: "شارژ کیف پول",
};

export const REASON_LABELS: Record<ManualReviewReason, string> = {
  digital_receipt_already_used: "رسید دیجیتال قبلاً برای رکورد دیگری استفاده شده",
  gateway_reported_failure_unconfirmed: "درگاه خطایی داده که معنی آن تأیید نشده",
  unverified_after_max_age: "بعد از سقف سن بررسی خودکار هنوز تأیید نشده",
  other: "دلیل ثبت‌نشده یا ناشناخته",
};

/** پنج محل ثبت شناخته‌شده (و فقط همین‌ها در خلاصه شمارش می‌شوند؛ `other` جدا). */
export const MANUAL_REVIEW_SOURCES: readonly { kind: ManualReviewKind; reason: KnownManualReviewReason }[] = [
  { kind: "payment", reason: "digital_receipt_already_used" },
  { kind: "payment", reason: "gateway_reported_failure_unconfirmed" },
  { kind: "topup", reason: "digital_receipt_already_used" },
  { kind: "topup", reason: "gateway_reported_failure_unconfirmed" },
  { kind: "topup", reason: "unverified_after_max_age" },
];

/** سقف پنجره (صفحه × اندازه صفحه): ادغام دو کالکشن با پنجره محدود انجام می‌شود. */
export const MAX_WINDOW = 1000;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const reasonRegex = (r: KnownManualReviewReason) => new RegExp(`^${escapeRegex(MANUAL_REVIEW_NOTE_PREFIX + r)}`);
const KNOWN_ANY = new RegExp(`^${escapeRegex(MANUAL_REVIEW_NOTE_PREFIX)}(?:${MANUAL_REVIEW_REASONS.join("|")})`);

export function classifyReason(note: string | null | undefined): ManualReviewReason {
  if (typeof note === "string") {
    for (const r of MANUAL_REVIEW_REASONS) if (reasonRegex(r).test(note)) return r;
  }
  return "other";
}

function filterFor(reason?: ManualReviewReason) {
  const base = { needsManualReview: true } as const;
  if (!reason) return base;
  if (reason === "other") return { ...base, reconciliationNote: { $not: KNOWN_ANY } };
  return { ...base, reconciliationNote: reasonRegex(reason) };
}

// فقط فیلدهای لازم؛ `cardPan`، `gatewayToken`، `processingToken` و… هرگز خوانده نمی‌شوند.
const PAYMENT_SELECT =
  "order amount walletAmount provider method status authority refId digitalReceipt failureReason reconciliationNote createdAt updatedAt";
const TOPUP_SELECT =
  "user amount status provider authority refId digitalReceipt failureReason reconciliationNote lastReconcileAt reconcileAttempts createdAt updatedAt";

export interface ManualReviewItem {
  kind: ManualReviewKind;
  kindLabel: string;
  sourceKey: string;
  reason: ManualReviewReason;
  reasonLabel: string;
  id: string;
  status: string;
  amount: number;
  walletAmount: number | null;
  provider: string | null;
  authority: string | null;
  refId: number | null;
  digitalReceipt: string | null;
  failureReason: string | null;
  note: string | null;
  order: { id: string; orderNumber: number | null } | null;
  user: { id: string; fullName: string | null; phoneNumber: string | null } | null;
  lastReconcileAt: Date | null;
  reconcileAttempts: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ManualReviewSummaryRow {
  kind: ManualReviewKind;
  reason: ManualReviewReason;
  count: number;
}

export interface ManualReviewResult {
  items: ManualReviewItem[];
  total: number;
  summary: ManualReviewSummaryRow[];
}

export interface ManualReviewQuery {
  page: number;
  pageSize: number;
  kind?: ManualReviewKind;
  reason?: ManualReviewReason;
}

type Row = Record<string, unknown> & { _id: unknown; createdAt: Date; updatedAt: Date };

const idOf = (v: unknown): string => String(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const time = (d: Date) => new Date(d).getTime();

export async function listManualReviews(q: ManualReviewQuery): Promise<ManualReviewResult> {
  const window = q.page * q.pageSize;
  const filter = filterFor(q.reason);
  const wantPayments = !q.kind || q.kind === "payment";
  const wantTopups = !q.kind || q.kind === "topup";

  const [payments, topups, paymentTotal, topupTotal, summary] = await Promise.all([
    wantPayments
      ? Payment.find(filter).sort({ updatedAt: -1, _id: -1 }).limit(window).select(PAYMENT_SELECT).lean<Row[]>()
      : Promise.resolve([] as Row[]),
    wantTopups
      ? WalletTopup.find(filter).sort({ updatedAt: -1, _id: -1 }).limit(window).select(TOPUP_SELECT).lean<Row[]>()
      : Promise.resolve([] as Row[]),
    wantPayments ? Payment.countDocuments(filter) : Promise.resolve(0),
    wantTopups ? WalletTopup.countDocuments(filter) : Promise.resolve(0),
    summarize(),
  ]);

  type Tagged = { kind: ManualReviewKind; row: Row };
  const merged: Tagged[] = [
    ...payments.map((row) => ({ kind: "payment" as const, row })),
    ...topups.map((row) => ({ kind: "topup" as const, row })),
  ].sort((a, b) => time(b.row.updatedAt) - time(a.row.updatedAt) || idOf(b.row._id).localeCompare(idOf(a.row._id)));

  const slice = merged.slice((q.page - 1) * q.pageSize, window);

  const orderIds = [...new Set(slice.filter((t) => t.kind === "payment").map((t) => idOf(t.row.order)))];
  const userIds = [...new Set(slice.filter((t) => t.kind === "topup").map((t) => idOf(t.row.user)))];
  const [orders, users] = await Promise.all([
    orderIds.length
      ? Order.find({ _id: { $in: orderIds } }, null, INCLUDE_UNREGISTERED).select("orderNumber").lean<{ _id: unknown; orderNumber?: number }[]>()
      : Promise.resolve([]),
    userIds.length
      ? User.find({ _id: { $in: userIds } })
          .select("fullName phoneNumber")
          .lean<{ _id: unknown; fullName?: string | null; phoneNumber?: string }[]>()
      : Promise.resolve([]),
  ]);
  const orderMap = new Map(orders.map((o) => [idOf(o._id), o]));
  const userMap = new Map(users.map((u) => [idOf(u._id), u]));

  const items: ManualReviewItem[] = slice.map(({ kind, row }) => {
    const note = str(row.reconciliationNote);
    const reason = classifyReason(note);
    const isPayment = kind === "payment";
    const order = isPayment ? orderMap.get(idOf(row.order)) : undefined;
    const user = !isPayment ? userMap.get(idOf(row.user)) : undefined;
    return {
      kind,
      kindLabel: KIND_LABELS[kind],
      sourceKey: `${kind}:${reason}`,
      reason,
      reasonLabel: REASON_LABELS[reason],
      id: idOf(row._id),
      status: String(row.status),
      amount: Number(row.amount),
      walletAmount: isPayment ? (num(row.walletAmount) ?? 0) : null,
      // رکوردهای قدیمی شارژ بدون فیلد provider = زرین‌پال (طبق توضیح مدل)
      provider: str(row.provider) ?? (isPayment ? null : "zarinpal"),
      authority: str(row.authority),
      refId: num(row.refId),
      digitalReceipt: str(row.digitalReceipt),
      failureReason: str(row.failureReason),
      note,
      order: isPayment ? { id: idOf(row.order), orderNumber: order?.orderNumber ?? null } : null,
      user: !isPayment
        ? { id: idOf(row.user), fullName: user?.fullName ?? null, phoneNumber: user?.phoneNumber ?? null }
        : null,
      lastReconcileAt: !isPayment ? ((row.lastReconcileAt as Date | null | undefined) ?? null) : null,
      reconcileAttempts: !isPayment ? (num(row.reconcileAttempts) ?? 0) : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });

  return { items, total: paymentTotal + topupTotal, summary };
}

/** شمارش هر پنج منبع + «other» هر کالکشن؛ مستقل از فیلتر صفحه. */
async function summarize(): Promise<ManualReviewSummaryRow[]> {
  const rows: { kind: ManualReviewKind; reason: ManualReviewReason }[] = [
    ...MANUAL_REVIEW_SOURCES,
    { kind: "payment", reason: "other" },
    { kind: "topup", reason: "other" },
  ];
  return Promise.all(
    rows.map(async ({ kind, reason }) => ({
      kind,
      reason,
      count:
        kind === "payment"
          ? await Payment.countDocuments(filterFor(reason))
          : await WalletTopup.countDocuments(filterFor(reason)),
    })),
  );
}

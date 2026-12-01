"use client";

import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatToman, toPersianDigits } from "@/lib/utils/format";

/**
 * نمای **فقط‌خواندنی** رکوردهای نیازمند بررسی دستی (Phase 5.1 / D4).
 * این کامپوننت فقط `GET` می‌زند. هیچ دکمه تأیید، استرداد، تغییر وضعیت یا حذف ندارد.
 */

type Kind = "payment" | "topup";
type Reason =
  | "digital_receipt_already_used"
  | "gateway_reported_failure_unconfirmed"
  | "unverified_after_max_age"
  | "other";

interface Item {
  kind: Kind;
  kindLabel: string;
  sourceKey: string;
  reason: Reason;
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
  lastReconcileAt: string | null;
  reconcileAttempts: number | null;
  createdAt: string;
  updatedAt: string;
}

interface SummaryRow {
  kind: Kind;
  reason: Reason;
  count: number;
}

interface Pagination {
  totalDocs: number;
  totalPages: number;
  page: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

const KIND_LABEL: Record<Kind, string> = { payment: "پرداخت سفارش", topup: "شارژ کیف پول" };
const REASON_LABEL: Record<Reason, string> = {
  digital_receipt_already_used: "رسید دیجیتال تکراری",
  gateway_reported_failure_unconfirmed: "خطای تأییدنشده درگاه",
  unverified_after_max_age: "تأییدنشده بعد از سقف سن",
  other: "دلیل ناشناخته",
};
const STATUS_LABEL: Record<string, string> = {
  pending: "در انتظار",
  processing: "در حال پردازش",
  paid: "پرداخت‌شده",
  failed: "ناموفق",
};
const PROVIDER_LABEL: Record<string, string> = { zarinpal: "زرین‌پال", sepehr: "سپهر", manual: "دستی" };

const fmtDate = (iso: string | null) => (iso ? toPersianDigits(new Date(iso).toLocaleString("fa-IR")) : "—");

export function ManualReviewList() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<"" | Kind>("");
  const [reason, setReason] = useState<"" | Reason>("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (kind) params.set("kind", kind);
    if (reason) params.set("reason", reason);
    let cancelled = false;
    fetch(`/api/v1/reconciliation/manual-review?${params.toString()}`)
      .then((res) => res.json())
      .then((body) => {
        if (cancelled) return;
        if (body.success) {
          setError(null);
          setItems(body.data.items);
          setSummary(body.data.summary);
          setPagination(body.pagination ?? null);
        } else {
          setItems([]);
          setError(body.message ?? "خطا در دریافت اطلاعات");
        }
      })
      .catch(() => {
        if (!cancelled) setError("ارتباط با سرور برقرار نشد");
      });
    return () => {
      cancelled = true;
    };
  }, [kind, reason, page]);

  const countOf = (k: Kind, r: Reason) => summary.find((s) => s.kind === k && s.reason === r)?.count ?? 0;
  const shownSummary = summary.filter((s) => s.count > 0 || s.reason !== "other");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2 text-xs">
        {shownSummary.map((s) => (
          <span key={`${s.kind}:${s.reason}`} className="rounded-md border border-border bg-card px-2 py-1 text-foreground">
            {KIND_LABEL[s.kind]} — {REASON_LABEL[s.reason]}: {toPersianDigits(countOf(s.kind, s.reason))}
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1.5">
          <span className="text-muted">نوع</span>
          <select
            className="rounded-md border border-border bg-card px-2 py-1"
            value={kind}
            onChange={(e) => {
              setItems(null);
              setPage(1);
              setKind(e.target.value as "" | Kind);
            }}
          >
            <option value="">همه</option>
            <option value="payment">پرداخت سفارش</option>
            <option value="topup">شارژ کیف پول</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span className="text-muted">دلیل</span>
          <select
            className="rounded-md border border-border bg-card px-2 py-1"
            value={reason}
            onChange={(e) => {
              setItems(null);
              setPage(1);
              setReason(e.target.value as "" | Reason);
            }}
          >
            <option value="">همه</option>
            {(Object.keys(REASON_LABEL) as Reason[]).map((r) => (
              <option key={r} value={r}>
                {REASON_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {!items && !error ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : null}
      {items && items.length === 0 && !error ? <p className="text-sm text-muted">موردی برای بررسی دستی وجود ندارد.</p> : null}

      {items?.map((it) => (
        <Card key={`${it.kind}:${it.id}`}>
          <CardContent className="flex flex-col gap-2 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                {it.kindLabel} — {formatToman(it.amount)}
              </span>
              <span className="text-xs text-muted">{STATUS_LABEL[it.status] ?? it.status}</span>
            </div>
            <p className="text-warning">{it.reasonLabel}</p>
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-muted sm:grid-cols-2">
              <div>شناسه رکورد: <span dir="ltr">{it.id}</span></div>
              {it.order ? (
                <div>
                  سفارش: {it.order.orderNumber !== null ? toPersianDigits(it.order.orderNumber) : "—"}
                </div>
              ) : null}
              {it.user ? (
                <div>
                  کاربر: {it.user.fullName ?? "—"}{" "}
                  {it.user.phoneNumber ? <span dir="ltr">{it.user.phoneNumber}</span> : null}
                </div>
              ) : null}
              {it.walletAmount !== null && it.walletAmount > 0 ? <div>سهم کیف پول: {formatToman(it.walletAmount)}</div> : null}
              {it.provider ? <div>درگاه: {PROVIDER_LABEL[it.provider] ?? it.provider}</div> : null}
              {it.authority ? <div>شناسه تراکنش درگاه: <span dir="ltr">{it.authority}</span></div> : null}
              {it.refId !== null ? <div>کد پیگیری: <span dir="ltr">{it.refId}</span></div> : null}
              {it.digitalReceipt ? <div>رسید دیجیتال: <span dir="ltr">{it.digitalReceipt}</span></div> : null}
              {it.failureReason ? <div>دلیل شکست ثبت‌شده: {it.failureReason}</div> : null}
              {it.reconcileAttempts !== null ? <div>تعداد تلاش بررسی خودکار: {toPersianDigits(it.reconcileAttempts)}</div> : null}
              {it.lastReconcileAt ? <div>آخرین بررسی خودکار: {fmtDate(it.lastReconcileAt)}</div> : null}
              <div>ایجاد: {fmtDate(it.createdAt)}</div>
              <div>آخرین تغییر: {fmtDate(it.updatedAt)}</div>
            </dl>
            {it.note ? <p className="text-xs text-muted" dir="ltr">{it.note}</p> : null}
          </CardContent>
        </Card>
      ))}

      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <Button type="button" size="sm" variant="secondary" disabled={!pagination.hasPrevPage} onClick={() => setPage((p) => p - 1)}>
            قبلی
          </Button>
          <span className="text-muted">
            صفحه {toPersianDigits(pagination.page)} از {toPersianDigits(pagination.totalPages)} — مجموع {toPersianDigits(pagination.totalDocs)}
          </span>
          <Button type="button" size="sm" variant="secondary" disabled={!pagination.hasNextPage} onClick={() => setPage((p) => p + 1)}>
            بعدی
          </Button>
        </div>
      ) : null}
    </div>
  );
}

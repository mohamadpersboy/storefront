"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { RewardOverview, RewardOverviewRow } from "@/lib/referrals/rewards";
import {
  formatNumber,
  formatPercent,
  formatPersonWithPhone,
  formatToman,
  toPersianDigits,
} from "@/lib/utils/format";

const BASE_URL = "/api/v1/referral-rewards";

function personLabel(name: string | null, phone: string | null): string {
  return phone ? formatPersonWithPhone(name, phone) : "کاربر حذف‌شده";
}

export function ReferralRewardsManager() {
  const [data, setData] = useState<RewardOverview | null>(null);
  const [period, setPeriod] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [paying, setPaying] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(period ? `${BASE_URL}?period=${period}` : BASE_URL)
      .then((res) => res.json())
      .then((body) => {
        if (cancelled) return;
        if (body.success) setData(body.data);
        else setError(body.message ?? "خطا در دریافت پاداش‌ها");
      })
      .catch(() => {
        if (!cancelled) setError("ارتباط با سرور برقرار نشد");
      });
    return () => {
      cancelled = true;
    };
  }, [period, reloadKey]);

  function selectPeriod(key: string) {
    setError(null);
    setMessage(null);
    setPeriod(key);
  }

  async function pay() {
    if (!data) return;
    setPaying(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(BASE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          period: data.selected.key,
          expectedTotal: data.selected.unpaidTotal,
        }),
      });
      const body = await res.json();
      if (res.ok && body.success) setMessage(body.message);
      else setError(body.message ?? "واریز انجام نشد");
    } catch {
      setError("ارتباط با سرور برقرار نشد. صفحه تازه شد؛ وضعیت واریز را ببینید.");
    } finally {
      setPaying(false);
      setConfirming(false);
      setReloadKey((key) => key + 1);
    }
  }

  if (!data) {
    return error ? (
      <p className="text-sm text-danger">{error}</p>
    ) : (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-10 w-full sm:w-80" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  const { selected } = data;
  const unpaidCount = selected.rows.filter((row) => !row.paidAt).length;

  return (
    <div className="flex flex-col gap-4">
      {data.percentage <= 0 ? (
        <Card>
          <CardContent className="p-4 text-sm text-foreground">
            درصد پاداش هنوز تعیین نشده است.{" "}
            <Link href="/dashboard/settings/referral" className="font-medium text-primary">
              تنظیمات دعوت دوستان
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col gap-1.5 sm:w-80">
        <span className="text-xs text-muted">دوره</span>
        <Combobox
          value={selected.key}
          onChange={selectPeriod}
          options={data.periods.map((p) => ({
            value: p.key,
            label:
              p.state === "open"
                ? `${p.label} (دوره جاری)`
                : p.unpaidTotal > 0
                  ? `${p.label} (پرداخت‌نشده)`
                  : p.label,
          }))}
        />
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-8">
            <div>
              <p className="text-xs text-muted">در انتظار واریز</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {formatToman(selected.unpaidTotal)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted">واریزشده</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {formatToman(selected.paidTotal)}
              </p>
            </div>
          </div>
          {selected.unpaidTotal > 0 ? (
            selected.state === "payable" ? (
              <Button type="button" onClick={() => setConfirming(true)}>
                تأیید و واریز به کیف پول‌ها
              </Button>
            ) : (
              <p className="text-sm text-muted">
                {selected.state === "open" ? "این دوره هنوز تمام نشده است. " : ""}
                از {selected.payableAtLabel} می‌توانید واریز کنید.
              </p>
            )
          ) : null}
        </CardContent>
      </Card>

      {message ? <p className="text-sm text-green-700">{message}</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}

      {selected.rows.length === 0 ? (
        <p className="text-sm text-muted">در این دوره پاداشی نیست.</p>
      ) : (
        selected.rows.map((row) => <RewardRow key={row.referrerId} row={row} />)
      )}

      <ConfirmDialog
        open={confirming}
        title="واریز پاداش دعوت"
        description={`${formatToman(selected.unpaidTotal)} به کیف پول ${formatNumber(unpaidCount)} نفر واریز می‌شود. این کار برگشت خودکار ندارد.`}
        confirmLabel="واریز شود"
        loading={paying}
        onConfirm={pay}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

function RewardRow({ row }: { row: RewardOverviewRow }) {
  return (
    <Card>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground">{personLabel(row.fullName, row.phoneNumber)}</p>
            <p className="mt-1 text-xs text-muted">
              {formatNumber(row.friendsCount)} دوست، {formatNumber(row.lines.length)} سفارش،{" "}
              {formatPercent(row.percentage)}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="font-semibold text-foreground">{formatToman(row.amount)}</span>
            <Badge tone={row.paidAt ? "success" : "warning"}>
              {row.paidAt ? "واریز شد" : "در انتظار"}
            </Badge>
          </div>
          <ChevronDown
            className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <ul className="divide-y divide-border border-t border-border">
          {row.lines.map((line) => (
            <li key={line.orderId} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="text-foreground">{personLabel(line.inviteeName, line.inviteePhone)}</p>
                <p className="mt-0.5 text-xs text-muted">
                  <Link href={`/dashboard/orders/${line.orderId}`} className="text-primary">
                    سفارش {toPersianDigits(line.orderNumber)}
                  </Link>
                  ، خرید {formatToman(line.base)}
                </p>
              </div>
              <span className="shrink-0 font-medium text-foreground">{formatToman(line.reward)}</span>
            </li>
          ))}
        </ul>
      </details>
    </Card>
  );
}

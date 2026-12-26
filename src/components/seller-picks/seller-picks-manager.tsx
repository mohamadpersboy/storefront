"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowUp, Package, Plus, Search, ThumbsUp, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toPersianDigits } from "@/lib/utils/format";
import type { SellerPickRow } from "@/lib/seller-picks/store";

type FoundProduct = { id: string; title: string; coverImage: string | null };

const HIDDEN_LABELS = {
  unpublished: "منتشر نشده؛ در سایت دیده نمی‌شود",
  no_image: "بدون تصویر؛ در سایت دیده نمی‌شود",
} as const;

const ICON_BUTTON =
  "flex size-9 items-center justify-center rounded-[var(--radius-sm)] text-muted hover:bg-surface-subtle disabled:opacity-30";

function Thumbnail({ url }: { url: string | null }) {
  return (
    <div className="relative aspect-[3/4] w-11 shrink-0 overflow-hidden rounded-[var(--radius-sm)] border border-border bg-surface-subtle">
      {url ? (
        <Image src={url} alt="" fill sizes="44px" className="object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center text-muted">
          <Package className="size-4" />
        </div>
      )}
    </div>
  );
}

export function SellerPicksManager() {
  const [picks, setPicks] = useState<SellerPickRow[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; items: FoundProduct[] } | null>(null);
  const search = query.trim();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/seller-picks")
      .then((res) => res.json())
      .then((body) => {
        if (cancelled) return;
        if (!body.success) throw new Error(body.message);
        setPicks(body.data);
        setLoadFailed(false);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  useEffect(() => {
    if (!search) return;
    let cancelled = false;
    const timeout = setTimeout(() => {
      fetch(`/api/v1/products?search=${encodeURIComponent(search)}&limit=8&status=published`)
        .then((res) => res.json())
        .then((body) => {
          if (!body.success) throw new Error(body.message);
          if (!cancelled) setFound({ query: search, items: body.data });
        })
        .catch(() => {
          if (!cancelled) setMessage("جستجو انجام نشد. دوباره تلاش کنید.");
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [search]);

  /** سرور همیشه فهرست تازه را برمی‌گرداند. */
  async function send(url: string, method: string, body?: unknown) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method,
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        setMessage(result.message ?? "تغییر ذخیره نشد");
        setReloadToken((token) => token + 1);
        return;
      }
      setPicks(result.data);
    } catch {
      setMessage("ارتباط با سرور برقرار نشد");
    } finally {
      setBusy(false);
    }
  }

  function move(index: number, step: 1 | -1) {
    if (!picks) return;
    const productIds = picks.map((pick) => pick.productId);
    [productIds[index], productIds[index + step]] = [productIds[index + step], productIds[index]];
    void send("/api/v1/seller-picks", "PATCH", { productIds });
  }

  if (loadFailed) {
    return (
      <Card>
        <ErrorState onRetry={() => setReloadToken((token) => token + 1)} />
      </Card>
    );
  }

  const pickedIds = new Set(picks?.map((pick) => pick.productId));
  const results = search && found?.query === search ? found.items : null;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader title="افزودن محصول" />
        <CardContent className="flex flex-col gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="نام محصول را بنویسید..."
              aria-label="جستجوی محصول"
              className="pr-9"
            />
          </div>
          {search && !results ? <p className="text-xs text-muted">در حال جستجو...</p> : null}
          {results?.length === 0 ? (
            <p className="text-xs text-muted">محصول منتشرشده‌ای با این نام پیدا نشد.</p>
          ) : null}
          {results && results.length > 0 ? (
            <ul className="divide-y divide-border rounded-[var(--radius-md)] border border-border">
              {results.map((product) => {
                const picked = pickedIds.has(product.id);
                return (
                  <li key={product.id} className="flex items-center gap-3 px-3 py-2">
                    <Thumbnail url={product.coverImage} />
                    <span className="min-w-0 flex-1 text-sm text-foreground">{product.title}</span>
                    <button
                      type="button"
                      disabled={busy || picked || !picks}
                      onClick={() => send("/api/v1/seller-picks", "POST", { productId: product.id })}
                      className="flex min-h-9 shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-xs font-medium text-primary hover:bg-surface-subtle disabled:text-muted"
                    >
                      {picked ? (
                        "در فهرست است"
                      ) : (
                        <>
                          <Plus className="size-4" />
                          افزودن
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      {message ? (
        <p role="alert" className="text-sm text-danger">
          {message}
        </p>
      ) : null}

      <Card>
        <CardHeader
          title="فهرست پیشنهاد فروشنده"
          description={picks ? `${toPersianDigits(picks.length)} محصول` : undefined}
        />
        {!picks ? (
          <div className="p-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="mb-3 h-16 w-full last:mb-0" />
            ))}
          </div>
        ) : picks.length === 0 ? (
          <EmptyState
            icon={ThumbsUp}
            title="هنوز محصولی اضافه نشده"
            description="تا وقتی این فهرست خالی است، این بخش در صفحه اصلی دیده نمی‌شود."
          />
        ) : (
          <ul className="divide-y divide-border">
            {picks.map((pick, index) => (
              <li
                key={pick.productId}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3"
              >
                <div className="flex min-w-0 flex-1 basis-full items-center gap-3 sm:basis-auto">
                  <Thumbnail url={pick.imageUrl} />
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                    <p className="text-sm font-medium text-foreground">{pick.title}</p>
                    {pick.hiddenReason ? (
                      <Badge tone="warning">{HIDDEN_LABELS[pick.hiddenReason]}</Badge>
                    ) : null}
                  </div>
                </div>
                <div className="mr-auto flex items-center gap-1 sm:mr-0">
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={busy || index === 0}
                    aria-label={`بالا بردن ${pick.title}`}
                    className={ICON_BUTTON}
                  >
                    <ArrowUp className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={busy || index === picks.length - 1}
                    aria-label={`پایین بردن ${pick.title}`}
                    className={ICON_BUTTON}
                  >
                    <ArrowDown className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => send(`/api/v1/seller-picks/${pick.productId}`, "DELETE")}
                    disabled={busy}
                    aria-label={`حذف ${pick.title} از پیشنهاد فروشنده`}
                    className={`${ICON_BUTTON} hover:text-danger`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

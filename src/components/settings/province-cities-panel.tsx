"use client";

import { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cityNameKey } from "@/lib/locations/city-name";

interface ManagedCity {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  isManual: boolean;
}

type ApiResult<T> = { ok: true; data: T } | { ok: false; message: string };

async function callApi<T>(url: string, method: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) return { ok: false, message: json.message ?? "خطایی رخ داد" };
    return { ok: true, data: json.data };
  } catch {
    return { ok: false, message: "ارتباط با سرور برقرار نشد" };
  }
}

export function ProvinceCitiesPanel({
  provinceId,
  provinceName,
  onChanged,
}: {
  provinceId: string;
  provinceName: string;
  onChanged: () => void;
}) {
  const [cities, setCities] = useState<ManagedCity[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [search, setSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<ManagedCity | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    callApi<ManagedCity[]>(`/api/v1/cities/manage?province=${provinceId}`, "GET").then((res) => {
      if (cancelled) return;
      if (res.ok) setCities(res.data);
      setLoadError(!res.ok);
    });
    return () => {
      cancelled = true;
    };
  }, [provinceId, reloadToken]);

  const visible = useMemo(() => {
    const key = cityNameKey(search);
    return (cities ?? []).filter((c) => !key || cityNameKey(c.name).includes(key));
  }, [cities, search]);

  /** یک درخواست تغییر؛ در موفقیت، فهرست و شمارنده استان تازه می‌شوند. */
  async function mutate<T>(
    request: () => Promise<ApiResult<T>>,
    successText: (data: T) => string,
  ): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    const res = await request();
    setBusy(false);
    if (!res.ok) {
      setNotice({ tone: "danger", text: res.message });
      return false;
    }
    setNotice({ tone: "success", text: successText(res.data) });
    setReloadToken((t) => t + 1);
    onChanged();
    return true;
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const added = await mutate(
      () => callApi<{ name: string }>("/api/v1/cities", "POST", { provinceId, name: newName }),
      (data) => `شهر «${data.name}» اضافه شد`,
    );
    if (added) setNewName("");
  }

  async function handleRename(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const saved = await mutate(
      () =>
        callApi<{ name: string; addressesUpdated: number }>(
          `/api/v1/cities/${editing.id}`,
          "PATCH",
          { name: editing.name },
        ),
      (data) =>
        data.addressesUpdated > 0
          ? `نام «${data.name}» ذخیره شد و ${data.addressesUpdated.toLocaleString("fa-IR")} آدرس مشتری هم به‌روز شد`
          : `نام «${data.name}» ذخیره شد`,
    );
    if (saved) setEditing(null);
  }

  function handleToggle(city: ManagedCity) {
    return mutate(
      () => callApi(`/api/v1/cities/${city.id}`, "PATCH", { isActive: !city.isActive }),
      () => `شهر «${city.name}» ${city.isActive ? "غیرفعال" : "فعال"} شد`,
    );
  }

  async function handleDelete() {
    if (!deleting) return;
    await mutate(
      () => callApi(`/api/v1/cities/${deleting.id}`, "DELETE"),
      () => `شهر «${deleting.name}» حذف شد`,
    );
    setDeleting(null);
  }

  if (loadError) return <ErrorState onRetry={() => setReloadToken((t) => t + 1)} />;
  if (!cities) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={handleAdd} className="flex gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="نام شهر جدید"
          aria-label={`نام شهر جدید در استان ${provinceName}`}
          maxLength={60}
        />
        <Button type="submit" className="shrink-0" disabled={busy || newName.trim().length < 2}>
          <Plus className="size-4" />
          افزودن
        </Button>
      </form>

      <Input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="جستجوی شهر"
        aria-label={`جستجوی شهر در استان ${provinceName}`}
      />

      <p
        role="status"
        className={
          notice
            ? `text-xs ${notice.tone === "danger" ? "text-danger" : "text-green-700"}`
            : "sr-only"
        }
      >
        {notice?.text}
      </p>

      {visible.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">
          {search ? "شهری با این نام پیدا نشد" : "هنوز شهری در این استان ثبت نشده است"}
        </p>
      ) : (
        <ul className="max-h-[28rem] divide-y divide-border overflow-y-auto rounded-[var(--radius-md)] border border-border bg-surface">
          {visible.map((city) =>
            editing?.id === city.id ? (
              <li key={city.id} className="p-2">
                <form onSubmit={handleRename} className="flex flex-wrap items-center gap-2">
                  <Input
                    autoFocus
                    value={editing.name}
                    onChange={(e) => setEditing({ id: city.id, name: e.target.value })}
                    aria-label={`نام جدید ${city.name}`}
                    maxLength={60}
                    className="h-9 min-w-40 flex-1"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={
                      busy || editing.name.trim().length < 2 || editing.name.trim() === city.name
                    }
                  >
                    ذخیره
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditing(null)}
                    disabled={busy}
                  >
                    انصراف
                  </Button>
                </form>
              </li>
            ) : (
              <li key={city.id} className="flex items-center gap-2 px-3 py-1.5">
                <span
                  className={`min-w-0 flex-1 text-sm ${city.isActive ? "text-foreground" : "text-muted"}`}
                >
                  {city.name}
                </span>
                {city.isManual ? <Badge tone="primary">دستی</Badge> : null}
                {city.isActive ? null : <Badge>غیرفعال</Badge>}
                <button
                  type="button"
                  onClick={() => handleToggle(city)}
                  disabled={busy}
                  aria-label={`${city.isActive ? "غیرفعال کردن" : "فعال کردن"} ${city.name}`}
                  className="h-9 shrink-0 rounded-[var(--radius-sm)] px-2 text-xs text-muted hover:bg-surface-subtle disabled:opacity-50"
                >
                  {city.isActive ? "غیرفعال کردن" : "فعال کردن"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    setEditing({ id: city.id, name: city.name });
                  }}
                  disabled={busy}
                  aria-label={`ویرایش ${city.name}`}
                  className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted hover:bg-surface-subtle disabled:opacity-50"
                >
                  <Pencil className="size-4" />
                </button>
                {city.isManual ? (
                  <button
                    type="button"
                    onClick={() => setDeleting(city)}
                    disabled={busy}
                    aria-label={`حذف ${city.name}`}
                    className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-danger hover:bg-red-50 disabled:opacity-50"
                  >
                    <Trash2 className="size-4" />
                  </button>
                ) : null}
              </li>
            ),
          )}
        </ul>
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="حذف شهر"
        description={`شهر «${deleting?.name ?? ""}» برای همیشه حذف می‌شود. اگر ممکن است دوباره لازم شود، آن را غیرفعال کنید.`}
        confirmLabel="حذف"
        confirmVariant="danger"
        loading={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

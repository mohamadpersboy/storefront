"use client";

import { useEffect, useState, useTransition } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { LocationsImportCard } from "@/components/settings/locations-import-card";
import { ProvinceCitiesPanel } from "@/components/settings/province-cities-panel";
import { cn } from "@/lib/utils/cn";

interface ProvinceSummary {
  id: string;
  name: string;
  code: string;
  activeCities: number;
  inactiveCities: number;
}

/**
 * استان‌ها ثابت و فقط خواندنی هستند؛ با باز کردن هر استان، شهرهایش
 * افزودن/ویرایش/غیرفعال/حذف می‌شوند.
 */
export function ProvincesCitiesManager() {
  const [provinces, setProvinces] = useState<ProvinceSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  // بعد از Import، پنل باز هم باید شهرهایش را دوباره بگیرد.
  const [importToken, setImportToken] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    startTransition(async () => {
      try {
        const res = await fetch("/api/v1/provinces/manage");
        const body = await res.json();
        if (!res.ok || !body.success) throw new Error(body.message);
        if (cancelled) return;
        setProvinces(body.data);
        setError(false);
      } catch {
        if (!cancelled) setError(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const reload = () => setReloadToken((t) => t + 1);

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader
          title="استان‌ها و شهرها"
          description="برای مدیریت شهرها، استان را باز کنید. شهر غیرفعال در فرم آدرس مشتری دیده نمی‌شود."
        />
        {error ? (
          <ErrorState onRetry={reload} />
        ) : !provinces ? (
          <div className="flex flex-col gap-3 p-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : provinces.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title="هنوز هیچ استانی ثبت نشده"
            description="فایل Excel استان‌ها و شهرها را از کارت پایین همین صفحه Import کنید."
          />
        ) : (
          <ul className="divide-y divide-border">
            {provinces.map((province) => {
              const open = openId === province.id;
              const panelId = `province-panel-${province.id}`;
              return (
                <li key={province.id}>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => setOpenId(open ? null : province.id)}
                    className="flex min-h-12 w-full items-center gap-3 px-5 py-3 text-start hover:bg-surface-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  >
                    <span className="flex-1 text-sm font-medium text-foreground">
                      {province.name}
                    </span>
                    <span className="text-xs text-muted">
                      {province.activeCities.toLocaleString("fa-IR")} شهر فعال
                      {province.inactiveCities > 0
                        ? `، ${province.inactiveCities.toLocaleString("fa-IR")} غیرفعال`
                        : ""}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-4 shrink-0 text-muted transition-transform",
                        open && "rotate-180",
                      )}
                    />
                  </button>
                  {open ? (
                    <div id={panelId} className="border-t border-border bg-surface-subtle p-4">
                      <ProvinceCitiesPanel
                        key={importToken}
                        provinceId={province.id}
                        provinceName={province.name}
                        onChanged={reload}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <LocationsImportCard
        onImported={() => {
          reload();
          setImportToken((t) => t + 1);
        }}
      />
    </div>
  );
}

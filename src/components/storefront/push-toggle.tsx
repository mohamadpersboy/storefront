"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { disablePush, enablePush, getPushState, type PushState } from "@/lib/pwa/push-client";
import { cn } from "@/lib/utils/cn";

const HINTS: Record<Exclude<PushState, "unavailable">, string> = {
  on: "خبر سفارش و موجود شدن کالا به همین دستگاه می‌رسد",
  off: "خبر سفارش و موجود شدن کالا را روی همین دستگاه بگیرید",
  blocked: "اعلان این سایت بسته است. از تنظیمات مرورگر یا گوشی بازش کنید.",
  "needs-install":
    "در آیفون، اول از دکمه اشتراک‌گذاری سافاری «Add to Home Screen» را بزنید و از همان آیکون وارد شوید.",
};

/**
 * روشن و خاموش کردن پوش نوتیفیکیشن همین دستگاه (FIX-061). تا وضعیت معلوم نشده،
 * یا اگر پوش ممکن نیست، چیزی نشان داده نمی‌شود.
 *
 * `onlyWhenOff`: برای صفحه اعلان‌ها؛ وقتی روشن است جای چت را نمی‌گیرد.
 */
export function PushToggle({ onlyWhenOff = false }: { onlyWhenOff?: boolean }) {
  const [state, setState] = useState<PushState>("unavailable");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    getPushState()
      .then((next) => active && setState(next))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  if (state === "unavailable") return null;
  if (onlyWhenOff && state !== "off" && !busy) return null;

  const isOn = state === "on";
  const canToggle = isOn || state === "off";

  async function toggle() {
    setBusy(true);
    setError(false);
    try {
      setState(await (isOn ? disablePush() : enablePush()));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-[var(--radius-lg)] border border-black/5 bg-white">
      <div className="flex items-center gap-3 px-4 py-3.5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
          <BellRing className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[var(--sf-ink)]">اعلان روی گوشی</p>
          <p
            role={error ? "alert" : undefined}
            className={cn(
              "mt-0.5 text-xs leading-5",
              error ? "text-red-600" : "text-[var(--sf-ink)]/50",
            )}
          >
            {error ? "انجام نشد. اینترنت را بررسی کنید و دوباره بزنید." : HINTS[state]}
          </p>
        </div>
        {canToggle ? (
          <button
            type="button"
            role="switch"
            aria-checked={isOn}
            aria-label="اعلان روی گوشی"
            onClick={toggle}
            disabled={busy}
            className="flex h-11 shrink-0 items-center disabled:opacity-50"
          >
            <span
              className={cn(
                "flex h-7 w-12 items-center rounded-full p-0.5 transition-colors",
                isOn ? "justify-end bg-[var(--color-primary)]" : "justify-start bg-gray-300",
              )}
            >
              <span className="size-6 rounded-full bg-white shadow-sm" />
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}

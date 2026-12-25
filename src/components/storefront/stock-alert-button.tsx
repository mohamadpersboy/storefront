"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BellCheck, BellPlus } from "lucide-react";
import { cn } from "@/lib/utils/cn";

type StockAlertButtonProps = {
  productId: string;
  variantId: string;
  isAuthenticated: boolean;
  subscribed: boolean;
  onChange: (variantId: string, subscribed: boolean) => void;
  onError: (message: string | null) => void;
};

/**
 * «موجود شد خبرم کن» برای اندازهٔ ناموجود؛ زدن دوباره آن را لغو می‌کند. اعلان
 * داخل حساب کاربری است، پس مهمان به ورود می‌رود و به همین صفحه برمی‌گردد.
 */
export function StockAlertButton({
  productId,
  variantId,
  isAuthenticated,
  subscribed,
  onChange,
  onError,
}: StockAlertButtonProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, setPending] = useState(false);

  function goToLogin() {
    router.push(`/login?redirect=${encodeURIComponent(pathname)}`);
  }

  async function handleClick() {
    if (pending) return;
    if (!isAuthenticated) {
      goToLogin();
      return;
    }
    setPending(true);
    onError(null);
    try {
      const response = await fetch("/api/v1/stock-alerts", {
        method: subscribed ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, variantId }),
      });
      if (response.status === 401) {
        goToLogin();
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        onError(body?.message ?? "ثبت نشد؛ دوباره تلاش کنید");
        return;
      }
      onChange(variantId, !subscribed);
    } catch {
      onError("خطا در برقراری ارتباط؛ دوباره تلاش کنید");
    } finally {
      setPending(false);
    }
  }

  const Icon = subscribed ? BellCheck : BellPlus;
  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={pending}
      aria-pressed={subscribed}
      className={cn(
        "flex h-12 max-w-[220px] flex-1 items-center justify-center gap-2 rounded-2xl text-sm font-bold transition-colors",
        subscribed
          ? "border border-[var(--color-primary)] bg-[var(--color-primary-soft)] text-[var(--color-primary)]"
          : "bg-[var(--color-primary)] text-white active:bg-[var(--color-primary-hover)]",
        pending && "opacity-70",
      )}
    >
      <Icon className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
      {subscribed ? "خبرتان می‌کنیم" : "موجود شد خبرم کن"}
    </button>
  );
}

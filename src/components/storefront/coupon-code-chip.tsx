"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/components/storefront/notification-actions";

const COPIED_FEEDBACK_MS = 1800;

/** کد تخفیف و دکمهٔ کپی در یک المان: زدن هر جای آن کد را کپی می‌کند. */
export function CouponCodeChip({ code, color }: { code: string; color: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function handleCopy() {
    if (!(await copyText(code))) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
  }

  const tone = copied ? "#059669" : color;

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`کپی کد تخفیف ${code}`}
      className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-dashed ps-2.5 pe-3 transition-colors active:opacity-70"
      style={{ borderColor: tone, backgroundColor: `${tone}0f`, color: tone }}
    >
      <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold" aria-live="polite">
        {copied ? (
          <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" strokeWidth={2} aria-hidden="true" />
        )}
        {copied ? "کپی شد" : "کپی"}
      </span>
      <span dir="ltr" className="min-w-0 break-all text-sm font-bold tracking-wider">
        {code}
      </span>
    </button>
  );
}

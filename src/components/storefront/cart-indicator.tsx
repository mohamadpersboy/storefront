"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";

const CART_CHANGED_EVENT = "sf:cart-changed";

/** بعد از هر تغییر موفق سبد در همین صفحه صدا زده می‌شود تا نقطه سبد تازه شود. */
export function notifyCartChanged(): void {
  window.dispatchEvent(new Event(CART_CHANGED_EVENT));
}

/**
 * آیا سبد کاربر کالا دارد؟ از `GET /api/v1/cart/count`. Guest (۴۰۱) یا خطای سرور
 * یعنی «نه». با عوض شدن `refreshKey` و بعد از `notifyCartChanged` دوباره خوانده می‌شود.
 */
export function useCartHasItems(refreshKey: string | null): boolean {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let controller: AbortController | null = null;
    function load() {
      controller?.abort();
      controller = new AbortController();
      fetch("/api/v1/cart/count", { signal: controller.signal, cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((body: { data?: { count?: number } } | null) => {
          setCount(Number(body?.data?.count) || 0);
        })
        .catch(() => {
          // قطع شبکه/Abort: مقدار قبلی می‌ماند.
        });
    }
    load();
    window.addEventListener(CART_CHANGED_EVENT, load);
    return () => {
      window.removeEventListener(CART_CHANGED_EVENT, load);
      controller?.abort();
    };
  }, [refreshKey]);

  return count > 0;
}

/**
 * نقطهٔ «سبد پر است»: لاجوردی تم، دقیقاً بالای آیکون سبد (وسط‌چین)،
 * بدون عدد. با framer-motion: ورود با `spring` (بزرگ‌شدن از صفر)،
 * خروج با کوچک‌شدن، و یک حلقهٔ آرام که مدام پخش می‌شود (Ping).
 */
export function CartDot({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <motion.span
      role="img"
      aria-label="سبد خرید شما کالا دارد"
      className="pointer-events-none absolute -top-1.5 left-1/2 size-1.5 -translate-x-1/2"
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0, opacity: 0 }}
      transition={
        reduceMotion ? { duration: 0.01 } : { type: "spring", stiffness: 500, damping: 18 }
      }
    >
      {!reduceMotion && (
        <motion.span
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-[var(--color-primary)]"
          animate={{ scale: [1, 2.6], opacity: [0.45, 0] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }}
        />
      )}
      <span className="absolute inset-0 rounded-full bg-[var(--color-primary)] ring-[1.5px] ring-white" />
    </motion.span>
  );
}

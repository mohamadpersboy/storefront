"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, useReducedMotion } from "framer-motion";
import { ImageOff, ShoppingCart } from "lucide-react";
import { CartDot, useCartHasItems } from "@/components/storefront/cart-indicator";
import { EmptyIllustration } from "@/components/storefront/empty-illustration";
import { MeshImage } from "@/components/storefront/mesh-image";
import type { CartPreview, CartPreviewItem } from "@/lib/cart/cart-preview";
import { formatNumber, TOMAN_GLYPH, toPersianDigits } from "@/lib/utils/format";

/** تعداد کالای هم‌زمان‌دیده‌شده؛ بقیه با اسکرول (هم‌الگو با پاپ‌آپ اعلان‌ها). */
const POPUP_VISIBLE_ITEMS = 3;

/**
 * دکمه سبد خرید هدر صفحه محصول + پاپ‌آپ کالاهای سبد (FIX-049).
 *
 * رفتار و اندازه‌ها هم‌الگو با `NotificationBell` است. باید آخرین دکمه گروه چپ هدر
 * باشد، چون فلش پاپ‌آپ (`left: 14`) زیر چپ‌ترین دکمه می‌افتد.
 */
export function CartPopup({ isAuthenticated }: { isAuthenticated: boolean }) {
  const [open, setOpen] = useState(false);
  const [cart, setCart] = useState<CartPreview | null>(null);
  const [guest, setGuest] = useState(!isAuthenticated);
  const [failed, setFailed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [listMaxHeight, setListMaxHeight] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const hasItems = useCartHasItems(null);
  const reduceMotion = useReducedMotion() ?? false;

  // هر بار باز شدن (و «تلاش دوباره») سبد تازه خوانده می‌شود.
  useEffect(() => {
    if (!open || !isAuthenticated) return;
    let cancelled = false;
    fetch("/api/v1/cart/preview", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (cancelled) return;
        if (response.status === 401) {
          setGuest(true);
          return;
        }
        if (!body?.success) throw new Error();
        setFailed(false);
        setCart(body.data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, isAuthenticated, reloadToken]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    function measure() {
      const rows = Array.from(list!.children) as HTMLElement[];
      setListMaxHeight(
        rows.length <= POPUP_VISIBLE_ITEMS
          ? null
          : rows.slice(0, POPUP_VISIBLE_ITEMS).reduce((sum, row) => sum + row.offsetHeight, 0),
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [open, cart, failed]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const items = cart?.items ?? [];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="سبد خرید"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500 active:bg-gray-200"
      >
        <span className="relative flex">
          <ShoppingCart className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          <AnimatePresence>
            {hasItems ? <CartDot key="dot" reduceMotion={reduceMotion} /> : null}
          </AnimatePresence>
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="سبد خرید"
          className="fixed left-4 z-50 w-[min(340px,calc(100vw-32px))] rounded-2xl border border-black/5 bg-white shadow-[0_16px_40px_rgba(3,23,37,0.18)]"
          style={{ top: "calc(env(safe-area-inset-top) + 68px)" }}
        >
          <span
            aria-hidden="true"
            className="absolute -top-2 h-0 w-0 border-x-8 border-b-8 border-x-transparent border-b-white"
            style={{ left: 14 }}
          />

          <div className="overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-black/5 px-4 py-3">
              <p className="text-sm font-semibold text-[var(--sf-ink)]">سبد خرید</p>
              {items.length > 0 && !failed ? (
                <p className="text-xs text-gray-500">{toPersianDigits(items.length)} کالا</p>
              ) : null}
            </div>

            {guest ? (
              <CartEmpty text="برای دیدن سبد خرید وارد حساب خود شوید." />
            ) : failed ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-gray-500">دریافت سبد خرید ناموفق بود</p>
                <button
                  type="button"
                  onClick={() => setReloadToken((token) => token + 1)}
                  className="mt-2 text-sm font-medium text-[var(--color-primary)]"
                >
                  تلاش دوباره
                </button>
              </div>
            ) : cart === null ? (
              <div className="flex flex-col gap-3 p-4" aria-busy="true">
                {Array.from({ length: POPUP_VISIBLE_ITEMS }).map((_, i) => (
                  <div key={i} className="flex gap-3">
                    <div className="size-14 animate-pulse rounded-lg bg-gray-100" />
                    <div className="flex-1 space-y-2 py-1">
                      <div className="h-3 w-2/3 animate-pulse rounded bg-gray-100" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-gray-100" />
                    </div>
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <CartEmpty text="سبد خرید شما خالی است." />
            ) : (
              <>
                <ul
                  ref={listRef}
                  tabIndex={0}
                  aria-label="کالاهای سبد خرید"
                  className="max-h-[60vh] divide-y divide-black/5 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  style={listMaxHeight ? { maxHeight: listMaxHeight } : undefined}
                >
                  {items.map((item) => (
                    <li key={item.id}>
                      <CartPopupRow item={item} onNavigate={() => setOpen(false)} />
                    </li>
                  ))}
                </ul>
                <div className="flex items-center justify-between border-t border-black/5 px-4 py-2.5 text-xs">
                  <span className="text-gray-500">جمع کالاها</span>
                  <span className="font-bold text-[var(--sf-ink)]">
                    {formatNumber(cart.cartTotal)} {TOMAN_GLYPH}
                  </span>
                </div>
              </>
            )}

            <Link
              href="/cart"
              onClick={() => setOpen(false)}
              className="block border-t border-black/5 px-4 py-3 text-center text-sm font-medium text-[var(--color-primary)]"
            >
              رفتن به سبد خرید
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function CartEmpty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-5 text-center">
      <EmptyIllustration kind="cart" className="w-36" />
      <p className="text-sm text-gray-500">{text}</p>
    </div>
  );
}

function CartPopupRow({ item, onNavigate }: { item: CartPreviewItem; onNavigate: () => void }) {
  const content = (
    <>
      <div className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-gray-100">
        {item.image ? (
          <MeshImage
            src={item.image}
            alt=""
            preview={item.imageBlurDataUrl}
            sizes="56px"
            className="object-cover"
          />
        ) : (
          <ImageOff className="m-auto mt-4 size-6 text-gray-300" strokeWidth={1.5} aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs leading-5 font-semibold text-[var(--sf-ink)]">
          {item.title ?? "محصول حذف‌شده"}
        </p>
        <p className="truncate text-[11px] leading-5 text-gray-500">
          {item.unit ? `${item.unit} × ` : "تعداد: "}
          {toPersianDigits(item.quantity)}
        </p>
        {item.isAvailable ? (
          <p className="text-xs leading-5 font-bold text-[var(--sf-ink)]">
            {formatNumber(item.itemTotal)} {TOMAN_GLYPH}
          </p>
        ) : (
          <p className="truncate text-[11px] leading-5 font-medium text-red-600">
            {item.unavailableReason ?? "ناموجود شده است"}
          </p>
        )}
      </div>
    </>
  );

  // کالای خارج از دسترس شاید صفحه نداشته باشد؛ پس لینک نمی‌گیرد.
  return item.slug ? (
    <Link
      href={`/products/${item.slug}`}
      onClick={onNavigate}
      className="flex items-center gap-3 px-4 py-2.5 active:bg-gray-50"
    >
      {content}
    </Link>
  ) : (
    <div className="flex items-center gap-3 px-4 py-2.5">{content}</div>
  );
}

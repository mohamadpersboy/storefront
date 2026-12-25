"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import {
  addGuestFavorite,
  isGuestFavorite,
  removeGuestFavorites,
  subscribeGuestFavorites,
} from "@/lib/storefront/guest-favorites";
import { sendFavoriteActivity } from "@/lib/storefront/product-activity";
import { cn } from "@/lib/utils/cn";

type ProductFavoriteButtonProps = {
  productId: string;
  isAuthenticated: boolean;
  initialIsFavorite: boolean;
};

/**
 * دکمه افزودن/حذف محصول از علاقه‌مندی‌ها — کنار دکمه اشتراک‌گذاری در
 * Top Bar.
 *
 * - کاربر واردشده: Optimistic UI روی `POST /api/v1/favorites/toggle`؛ شکست،
 *   حالت را برمی‌گرداند.
 * - مهمان (تصمیم مالک): بدون ورود، در مرورگر ذخیره می‌شود و بعد از ورود به
 *   حساب منتقل می‌شود (`guest-favorites.ts`).
 * - نشست منقضی (۴۰۱): افزودن مثل مهمان ذخیره می‌شود؛ حذف به ورود نیاز دارد.
 */
export function ProductFavoriteButton({
  productId,
  isAuthenticated,
  initialIsFavorite,
}: ProductFavoriteButtonProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [accountFavorite, setAccountFavorite] = useState(initialIsFavorite);
  const [pending, setPending] = useState(false);
  const guestFavorite = useSyncExternalStore(
    subscribeGuestFavorites,
    () => isGuestFavorite(productId),
    () => false,
  );
  const isFavorite = isAuthenticated ? accountFavorite : guestFavorite;

  function goToLogin() {
    router.push(`/login?redirect=${encodeURIComponent(pathname)}`);
  }

  async function handleClick() {
    if (pending) return;
    const next = !isFavorite;

    if (!isAuthenticated) {
      const saved = next ? addGuestFavorite(productId) : removeGuestFavorites([productId]);
      // حافظهٔ مرورگر بسته است؛ تنها راه ذخیره، ورود به حساب است.
      if (!saved) goToLogin();
      else if (next) sendFavoriteActivity(productId);
      return;
    }

    setAccountFavorite(next);
    setPending(true);

    try {
      const response = await fetch("/api/v1/favorites/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId }),
      });

      if (response.status === 401) {
        if (next && addGuestFavorite(productId)) {
          sendFavoriteActivity(productId);
          return;
        }
        setAccountFavorite(!next);
        goToLogin();
        return;
      }

      if (!response.ok) {
        setAccountFavorite(!next);
      } else if (next) {
        sendFavoriteActivity(productId);
      }
    } catch {
      setAccountFavorite(!next);
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={isFavorite}
      aria-label={isFavorite ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
      className="flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500 active:bg-gray-200"
    >
      <Heart
        className={cn(
          "h-5 w-5 transition-colors",
          isFavorite && "fill-[var(--sf-cherry)] text-[var(--sf-cherry)]",
        )}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </button>
  );
}

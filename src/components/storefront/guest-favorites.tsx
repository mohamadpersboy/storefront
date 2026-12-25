"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FavoritesGrid } from "@/components/storefront/favorites-grid";
import { FavoritesSkeleton } from "@/components/storefront/favorites-skeleton";
import type { ProductCardData } from "@/components/storefront/product-card";
import { ErrorState } from "@/components/ui/error-state";
import { mergeGuestFavorites, readGuestFavorites } from "@/lib/storefront/guest-favorites";

async function loadGuestCards(): Promise<ProductCardData[]> {
  const ids = readGuestFavorites();
  if (ids.length === 0) return [];
  const response = await fetch(`/api/v1/favorites/cards?ids=${ids.join(",")}`);
  if (!response.ok) throw new Error(`favorites cards: ${response.status}`);
  return (await response.json()).data.items;
}

/** فهرست علاقه‌مندی مشتریِ واردنشده؛ شناسه‌ها فقط در مرورگر خودش هستند. */
export function GuestFavorites() {
  const [items, setItems] = useState<ProductCardData[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadGuestCards()
      .then((cards) => !cancelled && setItems(cards))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (failed) {
    return (
      <ErrorState
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  if (!items) return <FavoritesSkeleton />;

  return (
    <>
      {items.length > 0 ? (
        <p className="mx-auto mb-3 max-w-xl rounded-[var(--radius-lg)] bg-[var(--color-primary-soft)] px-4 py-3 text-xs leading-6 text-[var(--sf-ink)]">
          این فهرست فقط روی همین دستگاه است.{" "}
          <Link href="/login?redirect=/favorites" className="font-bold text-[var(--color-primary)]">
            وارد حساب شوید
          </Link>{" "}
          تا همیشه بماند.
        </p>
      ) : null}
      <FavoritesGrid initialItems={items} isGuest />
    </>
  );
}

/** اگر انتقال هنگام ورود شکست خورده باشد، اینجا دوباره انجام می‌شود. */
export function GuestFavoritesSync() {
  const router = useRouter();
  useEffect(() => {
    void mergeGuestFavorites().then((merged) => merged && router.refresh());
  }, [router]);
  return null;
}

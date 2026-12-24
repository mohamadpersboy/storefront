import type { Types } from "mongoose";
import { Coupon, type ICoupon } from "@/models/Coupon";
import { CouponRedemption } from "@/models/CouponRedemption";
import { Notification } from "@/models/Notification";
import { Order } from "@/models/Order";
import { resolveCouponState, type CouponState } from "@/lib/storefront/coupon-state";

export const COUPONS_PAGE_SIZE = 10;

export type CouponCardData = {
  id: string;
  code: string;
  state: CouponState;
  isPrivate: boolean;
  discountPercentage: number;
  /** فقط برای کد حذف‌شده `true`؛ شرایط آن دیگر معلوم نیست. */
  termsUnknown: boolean;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  expiresAt: string | null;
  /** دفعات مجاز برای همین مشتری؛ `null` = سقف شخصی ندارد. */
  allowedUses: number | null;
  /** کد سقف کلی مشترک بین همه مشتری‌ها دارد. */
  hasSharedLimit: boolean;
  usedCount: number;
  orders: { id: string; orderNumber: number; discountAmount: number }[];
};

type LeanCoupon = ICoupon & { _id: Types.ObjectId };

/** مرتب‌سازی: قابل استفاده‌ها اول (نزدیک‌ترین انقضا)، بعد بقیه (تازه‌ترین). */
function compareCards(a: SortableCard, b: SortableCard): number {
  const aUsable = a.card.state === "usable";
  const bUsable = b.card.state === "usable";
  if (aUsable !== bUsable) return aUsable ? -1 : 1;
  return aUsable ? a.expiresAtMs - b.expiresAtMs : b.lastEventMs - a.lastEventMs;
}

type SortableCard = { card: CouponCardData; expiresAtMs: number; lastEventMs: number };

/**
 * کدهایی که این مشتری حق دیدنشان را دارد:
 * ۱. کد اختصاصی خودش، ۲. کد عمومی که با اعلان عمومی منتشر شده،
 * ۳. هر کدی که قبلاً استفاده کرده (حتی اگر حذف شده باشد).
 * کد عمومی اعلام‌نشده عمداً در خروجی نیست. کد غیرفعال یا شروع‌نشده هم
 * فقط اگر قبلاً استفاده شده باشد دیده می‌شود.
 */
async function loadCards(userId: string, now: Date): Promise<CouponCardData[]> {
  const [redemptions, announcedIds] = await Promise.all([
    CouponRedemption.find({ user: userId }).sort({ createdAt: -1 }).lean(),
    Notification.distinct("ref.id", {
      audience: "public",
      status: "published",
      publishAt: { $lte: now },
      "ref.kind": "coupon",
    }),
  ]);

  const [coupons, orders] = await Promise.all([
    Coupon.find({
      $or: [
        { type: "private", allowedUsers: userId },
        { type: "public", _id: { $in: announcedIds } },
        { _id: { $in: redemptions.map((r) => r.coupon) } },
      ],
    }).lean<LeanCoupon[]>(),
    Order.find({ _id: { $in: redemptions.map((r) => r.order) } })
      .select("orderNumber discount.couponCode discount.discountPercentage")
      .lean(),
  ]);

  const orderById = new Map(orders.map((order) => [String(order._id), order]));
  const usesByCoupon = new Map<string, typeof redemptions>();
  for (const redemption of redemptions) {
    const key = String(redemption.coupon);
    usesByCoupon.set(key, [...(usesByCoupon.get(key) ?? []), redemption]);
  }

  const cardOrders = (uses: typeof redemptions): CouponCardData["orders"] =>
    uses.flatMap((use) => {
      const order = orderById.get(String(use.order));
      return order
        ? [{ id: String(order._id), orderNumber: order.orderNumber, discountAmount: use.discountAmount }]
        : [];
    });

  const cards: SortableCard[] = [];

  for (const coupon of coupons) {
    const id = String(coupon._id);
    const uses = usesByCoupon.get(id) ?? [];
    usesByCoupon.delete(id);

    const isPrivate = coupon.type === "private";
    // سقف کلی کدی که فقط مال یک نفر است، در عمل سقف شخصی همان نفر است.
    const isSoleOwner = isPrivate && coupon.allowedUsers.length === 1;
    const personalLimits = [coupon.perUserLimit, isSoleOwner ? coupon.usageLimit : null].filter(
      (limit): limit is number => limit != null,
    );
    const allowedUses = personalLimits.length > 0 ? Math.min(...personalLimits) : null;

    const state = resolveCouponState(coupon, { usedByUser: uses.length, allowedUses, now });
    if (uses.length === 0 && (state === "inactive" || state === "not_started")) continue;

    cards.push({
      expiresAtMs: coupon.expiresAt.getTime(),
      lastEventMs: (uses[0]?.createdAt ?? coupon.expiresAt).getTime(),
      card: {
        id,
        code: coupon.code,
        state,
        isPrivate,
        discountPercentage: coupon.discountPercentage,
        termsUnknown: false,
        maxDiscountAmount: coupon.maxDiscountAmount ?? null,
        minOrderAmount: coupon.minOrderAmount ?? 0,
        expiresAt: coupon.expiresAt.toISOString(),
        allowedUses,
        hasSharedLimit: coupon.usageLimit != null && !isSoleOwner,
        usedCount: uses.length,
        orders: cardOrders(uses),
      },
    });
  }

  // کد حذف‌شده از پنل: کد و درصد از Snapshot سفارش خوانده می‌شود.
  for (const [id, uses] of usesByCoupon) {
    const snapshot = uses
      .map((use) => orderById.get(String(use.order))?.discount)
      .find((discount) => discount?.couponCode);
    if (!snapshot?.couponCode) continue;
    cards.push({
      expiresAtMs: 0,
      lastEventMs: uses[0].createdAt.getTime(),
      card: {
        id,
        code: snapshot.couponCode,
        state: "inactive",
        isPrivate: false,
        discountPercentage: snapshot.discountPercentage,
        termsUnknown: true,
        maxDiscountAmount: null,
        minOrderAmount: 0,
        expiresAt: null,
        allowedUses: null,
        hasSharedLimit: false,
        usedCount: uses.length,
        orders: cardOrders(uses),
      },
    });
  }

  return cards.sort(compareCards).map((entry) => entry.card);
}

export async function getUserCoupons(
  userId: string,
  page: number,
  { pageSize = COUPONS_PAGE_SIZE, now = new Date() }: { pageSize?: number; now?: Date } = {},
) {
  const cards = await loadCards(userId, now);
  const totalPages = Math.max(1, Math.ceil(cards.length / pageSize));
  const safePage = Math.min(page, totalPages);
  return {
    items: cards.slice((safePage - 1) * pageSize, safePage * pageSize),
    total: cards.length,
    page: safePage,
    totalPages,
  };
}

export async function countUsableCoupons(userId: string): Promise<number> {
  const cards = await loadCards(userId, new Date());
  return cards.filter((card) => card.state === "usable").length;
}

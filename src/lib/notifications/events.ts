import type { Types } from "mongoose";
import type { OrderStatus } from "@/lib/constants/order-status";
import { env } from "@/config/env";
import { dedupeKeys } from "./dedupe";
import { NOTIFICATION_LINKS } from "./links-map";
import { createNotifications, safeCreateNotification, safeCreateNotifications, type NewNotification } from "./service";
import {
  backInStockText,
  couponMeta,
  couponExpiryReminderText,
  couponExtendedText,
  orderCreatedText,
  orderStatusText,
  paymentFailedText,
  paymentSuccessText,
  personalCouponText,
  publicCouponText,
  referralFirstPurchaseText,
  referralRewardText,
  referralSignupText,
  type CouponSnapshot,
} from "./templates";
import { localDateKey } from "./timezone";

/**
 * توابع سطح‌دامنه: Serviceهای Order/Payment/Coupon/Referral فقط این
 * توابع را صدا می‌زنند. همه Best-effort هستند (شکست اعلان، عملیات
 * اصلی را Fail یا Rollback نمی‌کند) و بعد از موفقیت عملیات اصلی صدا
 * زده می‌شوند. Event Bus جدیدی وجود ندارد.
 */
type Id = string | Types.ObjectId;

export async function notifyOrderCreated(p: {
  orderId: Id;
  orderNumber: number;
  customerId: Id;
}): Promise<void> {
  const orderId = String(p.orderId);
  await safeCreateNotification({
    audience: "user",
    userId: p.customerId,
    type: "order",
    ...orderCreatedText(p.orderNumber),
    link: NOTIFICATION_LINKS.order(orderId),
    ref: { kind: "order", id: orderId },
    meta: { kind: "order", orderNumber: p.orderNumber, status: "pending" },
    dedupeKey: dedupeKeys.orderCreated(orderId),
  });
}

export async function notifyOrderStatusChanged(p: {
  orderId: Id;
  orderNumber: number;
  customerId: Id;
  status: OrderStatus;
  /** مبلغی که با لغو سفارش به کیف پول برگشته است. */
  refundedAmount?: number;
}): Promise<void> {
  const text = orderStatusText(p.status, p.orderNumber, p.refundedAmount);
  if (!text) return;
  const orderId = String(p.orderId);
  await safeCreateNotification({
    audience: "user",
    userId: p.customerId,
    type: "order",
    ...text,
    link: NOTIFICATION_LINKS.order(orderId),
    ref: { kind: "order", id: orderId },
    meta: { kind: "order", orderNumber: p.orderNumber, status: p.status },
    // وضعیت‌های سفارش فقط رو به جلو می‌روند؛ (سفارش، وضعیت) یکتاست.
    dedupeKey: dedupeKeys.orderStatus(orderId, p.status),
    push: true,
  });
}

export async function notifyPaymentResult(p: {
  paymentId: Id;
  orderId: Id;
  orderNumber: number;
  customerId: Id;
  success: boolean;
}): Promise<void> {
  const orderId = String(p.orderId);
  const paymentId = String(p.paymentId);
  await safeCreateNotification({
    audience: "user",
    userId: p.customerId,
    type: "order",
    ...(p.success ? paymentSuccessText(p.orderNumber) : paymentFailedText(p.orderNumber)),
    link: NOTIFICATION_LINKS.order(orderId),
    ref: { kind: "order", id: orderId },
    meta: {
      kind: "order",
      orderNumber: p.orderNumber,
      payment: p.success ? "success" : "failed",
    },
    dedupeKey: p.success
      ? dedupeKeys.paymentSuccess(paymentId)
      : dedupeKeys.paymentFailed(paymentId),
  });
}

export interface CouponForNotification extends CouponSnapshot {
  id: Id;
  startsAt: Date | null;
  type: "public" | "private";
  status: "active" | "inactive";
  allowedUsers: Id[];
}

/**
 * بعد از ساخت موفق Coupon و فقط وقتی ادمین «اطلاع‌رسانی» را زده باشد.
 * Snapshot اطلاعات کد در متن ذخیره می‌شود؛ `ref` فقط ردیابی است.
 */
export async function notifyCouponCreated(coupon: CouponForNotification, now = new Date()): Promise<void> {
  if (coupon.status !== "active" || coupon.expiresAt <= now) return;
  const couponId = String(coupon.id);
  const publishAt = coupon.startsAt && coupon.startsAt > now ? coupon.startsAt : now;

  if (coupon.type === "public") {
    await safeCreateNotification({
      audience: "public",
      type: "coupon",
      ...publicCouponText(coupon),
      link: NOTIFICATION_LINKS.coupons,
      ref: { kind: "coupon", id: couponId },
      meta: couponMeta(coupon),
      publishAt,
      expiresAt: coupon.expiresAt,
      dedupeKey: dedupeKeys.couponPublic(couponId),
    });
    return;
  }

  await safeCreateNotifications(
    coupon.allowedUsers.map(
      (userId): NewNotification => ({
        audience: "user",
        userId,
        type: "coupon",
        ...personalCouponText(coupon),
        link: NOTIFICATION_LINKS.coupons,
        ref: { kind: "coupon", id: couponId },
        meta: couponMeta(coupon),
        publishAt,
        expiresAt: coupon.expiresAt,
        dedupeKey: dedupeKeys.couponPersonal(couponId, String(userId)),
      }),
    ),
  );
}

/**
 * اعلان تمدید مهلت کد. `recipients` را `coupon-extension.ts` تعیین می‌کند:
 * `"public"` فقط برای کد عمومیِ قبلاً اعلام‌شده، وگرنه کاربران مجاز.
 */
export async function notifyCouponExtended(
  coupon: CouponForNotification,
  recipients: "public" | Id[],
  now = new Date(),
): Promise<void> {
  const couponId = String(coupon.id);
  const base = {
    type: "coupon" as const,
    ...couponExtendedText(coupon),
    link: NOTIFICATION_LINKS.coupons,
    ref: { kind: "coupon" as const, id: couponId },
    meta: couponMeta(coupon),
    publishAt: coupon.startsAt && coupon.startsAt > now ? coupon.startsAt : now,
    expiresAt: coupon.expiresAt,
  };

  if (recipients === "public") {
    await safeCreateNotification({
      ...base,
      audience: "public",
      dedupeKey: dedupeKeys.couponExtended(couponId, coupon.expiresAt),
    });
    return;
  }
  await safeCreateNotifications(
    recipients.map(
      (userId): NewNotification => ({
        ...base,
        audience: "user",
        userId,
        dedupeKey: dedupeKeys.couponExtended(couponId, coupon.expiresAt, String(userId)),
      }),
    ),
  );
}

export function buildCouponExpiryReminder(p: {
  coupon: CouponSnapshot & { id: Id };
  userId: Id;
  now: Date;
}): NewNotification {
  const couponId = String(p.coupon.id);
  return {
    audience: "user",
    userId: p.userId,
    type: "coupon_expiry",
    ...couponExpiryReminderText(p.coupon, p.now),
    link: NOTIFICATION_LINKS.coupons,
    ref: { kind: "coupon", id: couponId },
    meta: couponMeta(p.coupon),
    expiresAt: p.coupon.expiresAt,
    dedupeKey: dedupeKeys.couponExpiry(couponId, String(p.userId)),
  };
}

export async function notifyReferralSignup(p: {
  referralId: Id;
  referrerId: Id;
  invitee: { fullName?: string; phoneNumber: string };
}): Promise<void> {
  const referralId = String(p.referralId);
  await safeCreateNotification({
    audience: "user",
    userId: p.referrerId,
    type: "referral",
    ...referralSignupText(p.invitee),
    link: NOTIFICATION_LINKS.referral,
    ref: { kind: "referral", id: referralId },
    dedupeKey: dedupeKeys.referralSignup(referralId),
  });
}

export async function notifyReferralFirstPurchase(p: {
  referralId: Id;
  referrerId: Id;
}): Promise<void> {
  const referralId = String(p.referralId);
  await safeCreateNotification({
    audience: "user",
    userId: p.referrerId,
    type: "referral",
    ...referralFirstPurchaseText(),
    link: NOTIFICATION_LINKS.referral,
    ref: { kind: "referral", id: referralId },
    dedupeKey: dedupeKeys.referralFirstPurchase(referralId),
  });
}

/** پاداش یک دوره بعد از تأیید مالک به کیف پول واریز شد. */
export async function notifyReferralReward(p: {
  payoutId: Id;
  periodKey: string;
  periodLabel: string;
  referrerId: Id;
  amount: number;
}): Promise<void> {
  await safeCreateNotification({
    audience: "user",
    userId: p.referrerId,
    type: "referral",
    ...referralRewardText(p.amount, p.periodLabel),
    link: NOTIFICATION_LINKS.referral,
    ref: { kind: "referral", id: String(p.payoutId) },
    dedupeKey: dedupeKeys.referralReward(p.periodKey, String(p.referrerId)),
  });
}

export interface BackInStockRecipient {
  userId: string;
  sizes: Array<{ id: string; label: string }>;
  /** درخواست‌های «خبرم کن» که همین اعلان جوابشان است؛ خالی = فقط علاقه‌مندی. */
  alertIds: string[];
}

/**
 * یک اعلان برای هر کاربر، با همه اندازه‌هایی که دوباره قابل خرید شدند. برخلاف
 * بقیه، خطا را بالا می‌دهد تا درخواست «خبرم کن» بدون اعلان حذف نشود.
 */
export async function notifyBackInStock(
  product: { productId: Id; slug: string; title: string },
  recipients: BackInStockRecipient[],
  now = new Date(),
): Promise<void> {
  const dateKey = localDateKey(now, env.NOTIFICATION_TIMEZONE);
  await createNotifications(
    recipients.map(
      ({ userId, sizes, alertIds }): NewNotification => ({
        audience: "user",
        userId,
        type: "back_in_stock",
        ...backInStockText(
          product.title,
          sizes.map((size) => size.label),
        ),
        link: NOTIFICATION_LINKS.product(product.slug),
        ref: { kind: "product", id: String(product.productId) },
        dedupeKey: alertIds.length
          ? dedupeKeys.stockAlert(alertIds)
          : dedupeKeys.backInStock(
              sizes.map((size) => size.id),
              userId,
              dateKey,
            ),
        push: true,
      }),
    ),
  );
}

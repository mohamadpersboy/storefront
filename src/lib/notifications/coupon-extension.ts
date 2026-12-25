import type { Types } from "mongoose";
import type { CouponDocument } from "@/models/Coupon";
import { CouponRedemption } from "@/models/CouponRedemption";
import { Notification } from "@/models/Notification";
import { notifyCouponExtended } from "./events";

/**
 * بعد از ذخیرهٔ موفق تاریخ انقضای دیرتر صدا زده می‌شود. فقط کسانی خبردار
 * می‌شوند که کد را از قبل می‌شناختند و هنوز می‌توانند استفاده کنند؛ کد
 * عمومیِ اعلام‌نشده با این اعلان لو نمی‌رود. Best-effort است.
 */
export async function announceCouponExtension(
  coupon: CouponDocument,
  previousUsers: Types.ObjectId[],
  now = new Date(),
): Promise<void> {
  try {
    if (coupon.status !== "active" || coupon.expiresAt <= now) return;
    if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) return;

    if (coupon.type === "public") {
      const announced = await Notification.exists({
        audience: "public",
        status: "published",
        "ref.kind": "coupon",
        "ref.id": coupon._id,
      });
      if (announced) await notifyCouponExtended(coupon, "public", now);
      return;
    }

    const known = new Set(previousUsers.map(String));
    const uses = await CouponRedemption.aggregate<{ _id: unknown; n: number }>([
      { $match: { coupon: coupon._id } },
      { $group: { _id: "$user", n: { $sum: 1 } } },
    ]);
    const usedCounts = new Map(uses.map((u) => [String(u._id), u.n]));
    const recipients = coupon.allowedUsers.filter(
      (id) =>
        known.has(String(id)) &&
        (coupon.perUserLimit === null || (usedCounts.get(String(id)) ?? 0) < coupon.perUserLimit),
    );
    if (recipients.length > 0) await notifyCouponExtended(coupon, recipients, now);
  } catch (error) {
    console.error("[notifications] coupon extension announcement failed:", error);
  }
}

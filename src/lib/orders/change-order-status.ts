import mongoose from "mongoose";
import { Order, type OrderDocument } from "@/models/Order";
import { Product } from "@/models/Product";
import { canTransitionOrderStatus, type OrderStatus } from "@/lib/constants/order-status";
import { runInTransaction } from "@/lib/db/transaction";
import { getOrCreateWallet } from "@/lib/wallet/wallet-service";
import { refundCancelledOrder, refundPaymentsInSession } from "@/lib/orders/refund-cancelled-order";

export type ChangeOrderStatusResult =
  | { ok: true; order: OrderDocument; previousStatus: OrderStatus; refundedAmount: number }
  | { ok: false; status: 400 | 404 | 409; message: string };

/**
 * تغییر وضعیت سفارش. وضعیت، برگشت موجودی و (فقط در لغو) برگشت پول به کیف پول در یک
 * Transaction انجام می‌شوند: یا همه یا هیچ. تغییر وضعیت شرطی است، پس دو لغو هم‌زمان
 * موجودی و پول را دو بار برنمی‌گردانند. در «مرجوعی» پول خودکار برنمی‌گردد (تصمیم ادمین).
 */
export async function changeOrderStatus(params: {
  orderId: string;
  nextStatus: OrderStatus;
  note: string;
  actorId: string;
}): Promise<ChangeOrderStatusResult> {
  const { orderId, nextStatus, note, actorId } = params;
  const current = mongoose.isValidObjectId(orderId) ? await Order.findById(orderId) : null;
  if (!current) return { ok: false, status: 404, message: "سفارش یافت نشد" };

  const previousStatus = current.status;
  if (!canTransitionOrderStatus(previousStatus, nextStatus)) {
    return {
      ok: false,
      status: 400,
      message: `تغییر وضعیت از «${previousStatus}» به «${nextStatus}» مجاز نیست`,
    };
  }

  const cancelling = nextStatus === "cancelled";
  const refund = {
    orderId: current._id,
    orderNumber: current.orderNumber,
    customerId: String(current.customer),
    performedBy: actorId,
  };
  if (cancelling) await getOrCreateWallet(refund.customerId);

  const result = await runInTransaction(async (session) => {
    const options = session ? { session } : {};
    const order = await Order.findOneAndUpdate(
      { _id: current._id, status: previousStatus },
      {
        $set: { status: nextStatus },
        $push: { statusHistory: { status: nextStatus, changedAt: new Date(), changedBy: actorId, note } },
      },
      { returnDocument: "after", ...options },
    );
    if (!order) return null;

    if (cancelling || nextStatus === "returned") {
      for (const item of order.items) {
        await Product.updateOne(
          { _id: item.product, "variants._id": item.variantId },
          { $inc: { "variants.$.stock": item.quantity } },
          options,
        );
      }
    }
    return { order, refundedAmount: cancelling ? await refundPaymentsInSession(refund, session) : 0 };
  });

  if (!result) {
    return { ok: false, status: 409, message: "وضعیت سفارش هم‌زمان تغییر کرد؛ صفحه را تازه کنید" };
  }

  let { refundedAmount } = result;
  if (cancelling) {
    // پرداختی که درست هم‌زمان با لغو تأیید شده، در Snapshot بالا دیده نمی‌شود.
    try {
      refundedAmount += await refundCancelledOrder(refund);
    } catch (error) {
      console.error("[order-cancel] late refund pass failed:", (error as Error)?.name);
    }
  }
  return { ok: true, order: result.order, previousStatus, refundedAmount };
}

import { connectToDatabase } from "@/lib/db/connect";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { updateOrderStatusSchema } from "@/lib/validations/orders";
import type { OrderStatus } from "@/lib/constants/order-status";
import { changeOrderStatus } from "@/lib/orders/change-order-status";
import { formatToman } from "@/lib/utils/format";
import { logActivity } from "@/lib/audit/log-activity";
import { announceReturnedStock } from "@/lib/notifications/back-in-stock";
import { notifyOrderStatusChanged } from "@/lib/notifications/events";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiUser(PERMISSIONS.ORDERS_UPDATE);
  if (guard.response) return guard.response;
  const { user: actor } = guard;

  const { id } = await params;
  const json = await request.json().catch(() => null);
  const parsed = updateOrderStatusSchema.safeParse(json);

  if (!parsed.success) {
    return apiError("وضعیت انتخاب‌شده معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  const nextStatus = parsed.data.status as OrderStatus;
  const note = parsed.data.note ?? "";

  await connectToDatabase();
  const result = await changeOrderStatus({ orderId: id, nextStatus, note, actorId: String(actor._id) });
  if (!result.ok) return apiError(result.message, { status: result.status });
  const { order, previousStatus, refundedAmount } = result;

  await logActivity({
    actor,
    action: "order.status_changed",
    targetType: "Order",
    targetId: order.id,
    description: `وضعیت سفارش #${order.orderNumber} از «${previousStatus}» به «${nextStatus}» تغییر یافت${refundedAmount > 0 ? ` و ${formatToman(refundedAmount)} به کیف پول مشتری برگشت` : ""}`,
  });

  // یادداشت: قبلاً اینجا پیامک وضعیت به‌صورت خودکار ارسال می‌شد.
  // طبق درخواست کارفرما، این ارسال خودکار حذف شد — ارسال پیامک وضعیت
  // اکنون فقط دستی و از طریق دکمهٔ «ارسال وضعیت به مشتری» در صفحهٔ
  // جزئیات سفارش انجام می‌شود (ببینید:
  // POST /api/v1/orders/:id/notify-status).

  await notifyOrderStatusChanged({
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerId: order.customer,
    status: nextStatus,
    refundedAmount,
  });
  if (nextStatus === "cancelled" || nextStatus === "returned") {
    await announceReturnedStock(order.items);
  }

  return apiSuccess(
    { id: order.id, status: order.status, refundedAmount },
    {
      message:
        refundedAmount > 0
          ? `سفارش لغو شد و ${formatToman(refundedAmount)} به کیف پول مشتری برگشت`
          : "وضعیت سفارش با موفقیت تغییر کرد",
    },
  );
}

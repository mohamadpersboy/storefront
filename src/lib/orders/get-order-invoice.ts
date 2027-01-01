import mongoose from "mongoose";
import { buildOrderInvoice, type InvoiceOrderInput, type OrderInvoice } from "@/lib/orders/invoice";
import { ContactUs } from "@/models/ContactUs";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { User } from "@/models/User";

/**
 * فاکتور یک سفارش. با `customerId` فقط سفارش همان مشتری برمی‌گردد؛ سفارش
 * دیگران مثل سفارش ناموجود `null` است تا وجودش لو نرود. بدون `customerId`
 * فقط پشت بررسی `ORDERS_READ` صدا زده شود.
 */
export async function getOrderInvoice(
  orderId: string,
  options: { customerId?: string } = {},
): Promise<OrderInvoice | null> {
  if (!mongoose.isValidObjectId(orderId)) return null;

  const order = (await Order.findById(orderId)
    .select(
      "orderNumber customer status createdAt items.title items.unit items.colorName items.attributes items.unitPrice items.quantity items.lineTotal shippingAddress subtotal shippingCost shippingMethod discount totalAmount",
    )
    .lean()) as unknown as (InvoiceOrderInput & { customer: unknown }) | null;
  if (!order) return null;
  if (options.customerId !== undefined && String(order.customer) !== options.customerId) return null;

  const [payments, contact, customer] = await Promise.all([
    Payment.find({ order: orderId, status: "paid" })
      .sort({ createdAt: 1 })
      .select("amount walletAmount status provider method refId")
      .lean(),
    ContactUs.findOne().select("phone secondaryPhone address").lean(),
    User.findById(order.customer).select("fullName").lean(),
  ]);

  return buildOrderInvoice({ order, payments, contact, customerName: customer?.fullName });
}

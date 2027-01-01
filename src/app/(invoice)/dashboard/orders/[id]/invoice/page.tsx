import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { InvoiceToolbar } from "@/components/invoice/invoice-toolbar";
import { OrderInvoiceSheet } from "@/components/invoice/order-invoice-sheet";
import { getCurrentUser } from "@/lib/auth/current-user";
import { PERMISSIONS, roleHasPermission } from "@/lib/constants/rbac";
import { getOrderInvoice } from "@/lib/orders/get-order-invoice";

export const metadata: Metadata = { title: "فاکتور سفارش", robots: { index: false, follow: false } };

/** این صفحه Layout پنل را ندارد؛ پس دسترسی را خودش هم بررسی می‌کند (علاوه بر `proxy.ts`). */
export default async function DashboardInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  if (!user) redirect(`/login?redirect=/dashboard/orders/${id}/invoice`);
  if (!roleHasPermission(user.role, PERMISSIONS.ORDERS_READ)) notFound();

  const invoice = await getOrderInvoice(id);
  if (!invoice) notFound();

  return (
    <>
      <InvoiceToolbar backHref={`/dashboard/orders/${id}`} orderNumber={invoice.orderNumber} />
      <OrderInvoiceSheet invoice={invoice} />
    </>
  );
}

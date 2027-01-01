import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { InvoiceToolbar } from "@/components/invoice/invoice-toolbar";
import { OrderInvoiceSheet } from "@/components/invoice/order-invoice-sheet";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getOrderInvoice } from "@/lib/orders/get-order-invoice";

export const metadata: Metadata = { title: "فاکتور سفارش", robots: { index: false, follow: false } };

export default async function CustomerInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  if (!user) redirect(`/login?redirect=/orders/${id}/invoice`);

  const invoice = await getOrderInvoice(id, { customerId: String(user._id) });
  if (!invoice) notFound();

  return (
    <>
      <InvoiceToolbar backHref={`/orders/${id}`} orderNumber={invoice.orderNumber} />
      <OrderInvoiceSheet invoice={invoice} />
    </>
  );
}

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import CustomerInvoicePage from "@/app/(invoice)/orders/[id]/invoice/page";
import DashboardInvoicePage from "@/app/(invoice)/dashboard/orders/[id]/invoice/page";
import { connectToDatabase } from "@/lib/db/connect";
import { getOrderInvoice } from "@/lib/orders/get-order-invoice";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { User } from "@/models/User";

/** FIX-060 روی MongoDB واقعی: هر کس فقط فاکتوری را می‌بیند که اجازه‌اش را دارد. */
const suffix = String(Date.now()).slice(-5);
const ids: mongoose.Types.ObjectId[] = [];
let orderId = "";
let hiddenId = "";
const users: Record<string, { id: string; role: string }> = {};

const open = (page: typeof CustomerInvoicePage, id: string) => page({ params: Promise.resolve({ id }) });

beforeAll(async () => {
  await connectToDatabase();
  const people = [["owner", "customer"], ["other", "customer"], ["staff", "staff"]] as const;
  for (const [i, [key, role]] of people.entries()) {
    const user = await User.create({ phoneNumber: `09942${i}${suffix}`, role, fullName: `کاربر ${key}` });
    users[key] = user;
    ids.push(user._id);
  }
  const base = {
    customer: ids[0]!,
    items: [
      { product: new mongoose.Types.ObjectId(), variantId: new mongoose.Types.ObjectId(), title: "فرش آزمایشی", unit: "۶ متری", unitPrice: 2000, quantity: 1, lineTotal: 2000 },
    ],
    shippingAddress: { recipientName: "گیرنده", phoneNumber: "09120000000", province: "تهران", city: "تهران", addressLine: "خیابان", postalCode: "1234567890" },
    subtotal: 2000,
    shippingCost: 0,
    totalAmount: 2000,
    paymentMethod: "online" as const,
    prepaymentPercent: 0,
    prepaymentAmount: 0,
    remainingAmount: 0,
    notes: "یادداشت داخلی",
  };
  orderId = (await Order.create({ ...base, orderNumber: 900_000_000 + Number(suffix) })).id;
  hiddenId = (await Order.create({ ...base, orderNumber: 800_000_000 + Number(suffix), checkoutState: "awaiting_payment" })).id;
  await Payment.create({ description: "آزمایش فاکتور", order: orderId, amount: 2000, status: "paid", provider: "sepehr", authority: `itest-invoice-${suffix}`, initiatedBy: ids[0]! });
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await Order.collection.deleteMany({ customer: ids[0] });
    await Payment.collection.deleteMany({ order: new mongoose.Types.ObjectId(orderId) });
    await User.collection.deleteMany({ _id: { $in: ids } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: فاکتور چاپی", () => {
  it("صاحب سفارش فاکتور را می‌گیرد و یادداشت داخلی در آن نیست", async () => {
    const invoice = await getOrderInvoice(orderId, { customerId: users.owner!.id });
    expect(invoice).toMatchObject({ state: "paid", totalAmount: 2000, buyerName: "کاربر owner" });
    expect(JSON.stringify(invoice)).not.toContain("یادداشت داخلی");
    session.user = users.owner;
    await expect(open(CustomerInvoicePage, orderId)).resolves.toBeTruthy();
  });

  it("مشتری دیگر، شناسه غلط و سفارش پرداخت‌نشده سبد ۴۰۴ می‌گیرند", async () => {
    session.user = users.other;
    await expect(open(CustomerInvoicePage, orderId)).rejects.toThrow("404");
    session.user = users.owner;
    await expect(open(CustomerInvoicePage, "xyz")).rejects.toThrow("404");
    await expect(open(CustomerInvoicePage, hiddenId)).rejects.toThrow("404");
  });

  it("مهمان به صفحه ورود می‌رود", async () => {
    session.user = null;
    await expect(open(CustomerInvoicePage, orderId)).rejects.toThrow("NEXT_REDIRECT");
    await expect(open(DashboardInvoicePage, orderId)).rejects.toThrow("NEXT_REDIRECT");
  });

  it("فاکتور پنل برای کارمند باز و برای مشتری بسته است، حتی صاحب سفارش", async () => {
    session.user = users.staff;
    await expect(open(DashboardInvoicePage, orderId)).resolves.toBeTruthy();
    session.user = users.owner;
    await expect(open(DashboardInvoicePage, orderId)).rejects.toThrow("404");
  });
});

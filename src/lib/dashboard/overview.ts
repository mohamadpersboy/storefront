import type { Types } from "mongoose";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/constants/order-status";
import { ROLES } from "@/lib/constants/rbac";
import {
  BUSINESS_TIME_ZONE,
  formatTehranDateTime,
  getTehranPeriods,
} from "@/lib/dashboard/tehran-period";
import { connectToDatabase } from "@/lib/db/connect";
import { formatPersonWithPhone } from "@/lib/utils/format";
import { AmazingOffer } from "@/models/AmazingOffer";
import { Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { Product } from "@/models/Product";
import { User } from "@/models/User";

export const RECENT_ORDERS_LIMIT = 5;
export const TOP_PRODUCTS_LIMIT = 5;

export interface RecentOrderRow {
  id: string;
  orderNumber: number;
  customerName: string;
  itemsCount: number;
  total: number;
  status: OrderStatus;
  createdAt: string;
}

export interface TopProductRow {
  id: string;
  title: string;
  sold: number;
  revenue: number;
}

export interface DashboardOverview {
  todaySales: number;
  monthSales: number;
  ordersCount: number;
  pendingOrders: number;
  customersCount: number;
  productsCount: number;
  outOfStockProducts: number;
  activeAmazingOffers: number;
  salesTrend: Array<{ label: string; value: number }>;
  orderStatusCounts: Array<{ status: OrderStatus; value: number }>;
  recentOrders: RecentOrderRow[];
  topProducts: TopProductRow[];
}

/**
 * «فروش» = پول واقعاً دریافت‌شده بابت سفارش.
 * - هر Payment پرداخت‌شده یک بار: سهم درگاه/دستی (`amount`) + سهم کیف پول.
 * - پول برگشت‌خورده (`refunded`) و چک عودتی (`returned`) وضعیت `paid` ندارند.
 * - شارژ کیف پول در `WalletTopup` است و این‌جا نمی‌آید؛ وقتی خرج سفارش شود
 *   به‌عنوان `walletAmount` حساب می‌شود، پس یک پول دو بار شمرده نمی‌شود.
 */
const receivedAmount = { $add: ["$amount", { $ifNull: ["$walletAmount", 0] }] };
const receivedAt = { $ifNull: ["$paidAt", "$createdAt"] };

const paidBetween = (from: Date, to: Date) => [
  { $match: { status: "paid" } },
  { $set: { receivedAt, received: receivedAmount } },
  { $match: { receivedAt: { $gte: from, $lte: to } } },
];

async function getDailySales(from: Date, to: Date): Promise<Map<string, number>> {
  const rows = await Payment.aggregate<{ _id: string; total: number }>([
    ...paidBetween(from, to),
    {
      $group: {
        _id: { $dateToString: { date: "$receivedAt", format: "%Y-%m-%d", timezone: BUSINESS_TIME_ZONE } },
        total: { $sum: "$received" },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id, r.total]));
}

/**
 * پرفروش‌های ماه: سفارش‌هایی که در این ماه پولی برایشان رسیده و لغو یا
 * مرجوع نشده‌اند. مبلغ هر کالا سهم آن از پول رسیده است (بدون هزینه
 * ارسال)، پس سفارش بیعانه‌ای بیشتر از پول دریافتی نشان داده نمی‌شود.
 */
async function getTopProducts(from: Date, to: Date): Promise<TopProductRow[]> {
  const rows = await Payment.aggregate<{ _id: Types.ObjectId; title: string; sold: number; revenue: number }>([
    ...paidBetween(from, to),
    { $group: { _id: "$order", received: { $sum: "$received" } } },
    { $lookup: { from: Order.collection.name, localField: "_id", foreignField: "_id", as: "order" } },
    { $unwind: "$order" },
    { $match: { "order.status": { $nin: ["cancelled", "returned"] } } },
    {
      $set: {
        goodsShare: {
          $cond: [
            { $and: [{ $gt: ["$order.totalAmount", 0] }, { $gt: ["$order.subtotal", 0] }] },
            {
              $divide: [
                {
                  $multiply: [
                    "$received",
                    { $subtract: ["$order.totalAmount", { $ifNull: ["$order.shippingCost", 0] }] },
                  ],
                },
                { $multiply: ["$order.totalAmount", "$order.subtotal"] },
              ],
            },
            0,
          ],
        },
      },
    },
    { $unwind: "$order.items" },
    {
      $group: {
        _id: "$order.items.product",
        title: { $last: "$order.items.title" },
        sold: { $sum: "$order.items.quantity" },
        revenue: { $sum: { $multiply: ["$order.items.lineTotal", "$goodsShare"] } },
      },
    },
    { $sort: { sold: -1, revenue: -1, _id: 1 } },
    { $limit: TOP_PRODUCTS_LIMIT },
  ]);
  return rows.map((r) => ({
    id: String(r._id),
    title: r.title,
    sold: r.sold,
    revenue: Math.max(0, Math.round(r.revenue)),
  }));
}

async function getRecentOrders(): Promise<RecentOrderRow[]> {
  const orders = await Order.find()
    .sort({ createdAt: -1, _id: -1 })
    .limit(RECENT_ORDERS_LIMIT)
    .select("orderNumber customer items.quantity totalAmount status createdAt")
    .lean();
  // کاربر حذف‌شده هم باید نام داشته باشد؛ aggregate از فیلتر Soft Delete عبور نمی‌کند.
  const customers = await User.aggregate<{ _id: Types.ObjectId; fullName?: string; phoneNumber: string }>([
    { $match: { _id: { $in: orders.map((o) => o.customer) } } },
    { $project: { fullName: 1, phoneNumber: 1 } },
  ]);
  const byId = new Map(customers.map((c) => [String(c._id), c]));
  return orders.map((o) => {
    const customer = byId.get(String(o.customer));
    return {
      id: String(o._id),
      orderNumber: o.orderNumber,
      customerName: customer ? formatPersonWithPhone(customer.fullName, customer.phoneNumber) : "مشتری نامشخص",
      itemsCount: o.items.reduce((sum, item) => sum + item.quantity, 0),
      total: o.totalAmount,
      status: o.status,
      createdAt: formatTehranDateTime(o.createdAt),
    };
  });
}

export async function getDashboardOverview(now: Date = new Date()): Promise<DashboardOverview> {
  await connectToDatabase();
  const periods = getTehranPeriods(now);
  const salesFrom = periods.trendStart < periods.monthStart ? periods.trendStart : periods.monthStart;

  const [
    dailySales,
    topProducts,
    recentOrders,
    statusRows,
    customersCount,
    productsCount,
    outOfStockProducts,
    activeAmazingOffers,
  ] = await Promise.all([
    getDailySales(salesFrom, now),
    getTopProducts(periods.monthStart, now),
    getRecentOrders(),
    Order.aggregate<{ _id: OrderStatus; value: number }>([{ $group: { _id: "$status", value: { $sum: 1 } } }]),
    User.countDocuments({ role: ROLES.CUSTOMER, deletedAt: null }),
    Product.countDocuments({ deletedAt: null }),
    // ناموجود = منتشرشده، ولی هیچ Variant فعالی موجودی ندارد.
    Product.countDocuments({
      deletedAt: null,
      status: "published",
      variants: { $not: { $elemMatch: { isActive: { $ne: false }, stock: { $gt: 0 } } } },
    }),
    AmazingOffer.countDocuments({ isActive: true, startAt: { $lte: now }, endAt: { $gte: now } }),
  ]);

  const countByStatus = new Map(statusRows.map((r) => [r._id, r.value]));
  let monthSales = 0;
  for (const [key, total] of dailySales) if (periods.monthKeys.has(key)) monthSales += total;

  return {
    todaySales: dailySales.get(periods.todayKey) ?? 0,
    monthSales,
    ordersCount: statusRows.reduce((sum, r) => sum + r.value, 0),
    pendingOrders: countByStatus.get("pending") ?? 0,
    customersCount,
    productsCount,
    outOfStockProducts,
    activeAmazingOffers,
    salesTrend: periods.trendDays.map((d) => ({ label: d.label, value: dailySales.get(d.key) ?? 0 })),
    orderStatusCounts: ORDER_STATUSES.map((status) => ({ status, value: countByStatus.get(status) ?? 0 })),
    recentOrders,
    topProducts,
  };
}

import mongoose from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INCLUDE_UNREGISTERED, Order, REGISTERED_ORDER_FILTER } from "@/models/Order";

/**
 * سفارش پرداخت‌نشده سبد نباید در هیچ خواندن عادی دیده شود (FIX-043). Driver ساختگی
 * است و فقط فیلتری را می‌گیرد که واقعاً به Mongo می‌رسد.
 */
const id = new mongoose.Types.ObjectId();
const seen: unknown[] = [];
const cursor = { toArray: async () => [], close: async () => undefined };

const capture = (method: string, result: unknown) =>
  vi.spyOn(Order.collection as unknown as Record<string, () => unknown>, method).mockImplementation(((filter: unknown) => {
    seen.push(filter);
    return result;
  }) as never);

function stubDriver() {
  capture("findOne", Promise.resolve(null));
  capture("find", cursor);
  capture("countDocuments", Promise.resolve(0));
  capture("aggregate", cursor);
}

afterEach(() => {
  vi.restoreAllMocks();
  seen.length = 0;
});

describe("دیده نشدن سفارش پرداخت‌نشده سبد", () => {
  it.each<[string, () => PromiseLike<unknown>]>([
    ["findById", () => Order.findById(id)],
    ["findOne lean", () => Order.findOne({ customer: id }).lean()],
    ["find", () => Order.find({ customer: id }).lean()],
    ["exists", () => Order.exists({ customer: id })],
    ["countDocuments", () => Order.countDocuments({ customer: id })],
  ])("%s فقط سفارش ثبت‌شده را می‌خواند", async (_name, read) => {
    stubDriver();
    await read();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ checkoutState: null });
  });

  it("aggregate اول سفارش‌های پرداخت‌نشده را کنار می‌گذارد", async () => {
    stubDriver();
    await Order.aggregate([{ $group: { _id: "$status" } }]);
    expect((seen[0] as unknown[])[0]).toEqual({ $match: { checkoutState: null } });
  });

  it("paginate هم فهرست و هم تعداد را فیلتر می‌کند", async () => {
    stubDriver();
    await Order.paginate({ ...REGISTERED_ORDER_FILTER }, { page: 1, limit: 5 });
    expect(seen.length).toBeGreaterThan(0);
    for (const filter of seen) expect(filter).toMatchObject({ checkoutState: null });
  });

  it("فقط کد پرداخت با گزینه صریح همه را می‌بیند", async () => {
    stubDriver();
    await Order.findById(id, null, INCLUDE_UNREGISTERED);
    await Order.find({ customer: id }, null, INCLUDE_UNREGISTERED).lean();
    for (const filter of seen) expect(filter).not.toHaveProperty("checkoutState");
  });
});

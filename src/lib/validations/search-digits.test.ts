import { describe, expect, it } from "vitest";
import { checksListQuerySchema } from "@/lib/validations/checks";
import { customersListQuerySchema } from "@/lib/validations/customers";
import { ordersListQuerySchema } from "@/lib/validations/orders";
import { usersListQuerySchema } from "@/lib/validations/users";

describe("جستجو با ارقام فارسی", () => {
  it.each([
    ["customers", customersListQuerySchema],
    ["users", usersListQuerySchema],
    ["orders", ordersListQuerySchema],
    ["checks", checksListQuerySchema],
  ])("%s: شماره موبایل فارسی به ارقام انگلیسی تبدیل می‌شود", (_name, schema) => {
    expect(schema.parse({ search: " ۰۹۱۲۳۴۵۶۷۸۹ " }).search).toBe("09123456789");
    expect(schema.parse({ search: "رضایی" }).search).toBe("رضایی");
    expect(schema.parse({}).search).toBeUndefined();
  });
});

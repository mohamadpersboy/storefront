import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  dashboardNavBottom,
  dashboardNavGroups,
  dashboardNavTop,
  findActiveNavGroupId,
  isNavItemActive,
} from "./dashboard-nav";

const allItems = [
  ...dashboardNavTop,
  ...dashboardNavGroups.flatMap((group) => group.items),
  ...dashboardNavBottom,
];

describe("منوی پنل", () => {
  it("هیچ بخشی گم یا تکراری نشده و هر لینک صفحه واقعی دارد", () => {
    const hrefs = allItems.map((item) => item.href);
    expect(hrefs).toHaveLength(19);
    expect(new Set(hrefs).size).toBe(19);
    for (const href of hrefs) {
      expect(existsSync(path.join(process.cwd(), "src/app/(dashboard)", href, "page.tsx")), href).toBe(true);
    }
  });

  it("گروه صفحه فعلی را پیدا می‌کند، زیرصفحه‌ها هم", () => {
    expect(findActiveNavGroupId("/dashboard/orders/123")).toBe("sales");
    expect(findActiveNavGroupId("/dashboard/wallets/withdrawals")).toBe("finance");
    expect(findActiveNavGroupId("/dashboard")).toBeNull();
    expect(findActiveNavGroupId("/dashboard/settings/banners")).toBeNull();
  });

  it("«داشبورد» روی زیرصفحه‌ها فعال نیست و پیشوند ناقص حساب نمی‌شود", () => {
    expect(isNavItemActive("/dashboard", "/dashboard/orders")).toBe(false);
    expect(isNavItemActive("/dashboard", "/dashboard")).toBe(true);
    expect(isNavItemActive("/dashboard/orders", "/dashboard/orders-x")).toBe(false);
  });
});

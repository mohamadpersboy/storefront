import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/lib/constants/rbac";

const { getStoredRole } = vi.hoisted(() => ({ getStoredRole: vi.fn() }));
vi.mock("@/lib/auth/stored-role", () => ({ getStoredRole }));

import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { proxy } from "@/proxy";

const USER_ID = "64b000000000000000000001";

async function visit(cookieRole: Role | null) {
  const headers = new Headers();
  if (cookieRole) {
    const token = await createSessionToken({
      userId: USER_ID,
      phoneNumber: "09120000000",
      role: cookieRole,
    });
    headers.set("cookie", `${SESSION_COOKIE_NAME}=${token}`);
  }
  const response = await proxy(
    new NextRequest("https://example.test/dashboard/orders", { headers }),
  );
  return response.headers.get("location");
}

describe("proxy: ورود به پنل", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_SECRET", "x".repeat(32));
    vi.spyOn(console, "error").mockImplementation(() => {});
    getStoredRole.mockReset();
  });

  it.each(["staff", "admin", "super_admin"] as const)(
    "مشتری‌ای که تازه %s شده بدون ورود دوباره وارد پنل می‌شود",
    async (role) => {
      getStoredRole.mockResolvedValue(role);
      expect(await visit("customer")).toBeNull();
      expect(getStoredRole).toHaveBeenCalledWith(USER_ID);
    },
  );

  it.each(["customer", null])(
    "نقش دیتابیس %s به صفحه اصلی برمی‌گردد",
    async (role) => {
      getStoredRole.mockResolvedValue(role);
      expect(await visit("customer")).toBe("https://example.test/");
    },
  );

  it.each(["staff", "admin", "super_admin"] as const)(
    "کوکی قدیمی %s بعد از گرفته شدن نقش یا غیرفعال شدن وارد پنل نمی‌شود",
    async (cookieRole) => {
      getStoredRole.mockResolvedValue("customer");
      expect(await visit(cookieRole)).toBe("https://example.test/");

      getStoredRole.mockResolvedValue(null);
      expect(await visit(cookieRole)).toBe("https://example.test/");
    },
  );

  it("کارمند فعلی وارد پنل می‌شود", async () => {
    getStoredRole.mockResolvedValue("staff");
    expect(await visit("staff")).toBeNull();
  });

  it.each(["customer", "staff"] as const)(
    "اگر دیتابیس جواب ندهد، پنل با کوکی %s باز نمی‌شود",
    async (cookieRole) => {
      getStoredRole.mockRejectedValue(new Error("db down"));
      expect(await visit(cookieRole)).toBe("https://example.test/");
    },
  );

  it("مهمان به صفحه ورود می‌رود", async () => {
    expect(await visit(null)).toBe(
      "https://example.test/login?redirect=%2Fdashboard%2Forders",
    );
    expect(getStoredRole).not.toHaveBeenCalled();
  });
});

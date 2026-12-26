import { describe, it, expect } from "vitest";
import { canAssignRole, PERMISSIONS, roleHasPermission, ROLES } from "@/lib/constants/rbac";

describe("canAssignRole", () => {
  it("allows super_admin to assign any role", () => {
    expect(canAssignRole(ROLES.SUPER_ADMIN, ROLES.SUPER_ADMIN)).toBe(true);
    expect(canAssignRole(ROLES.SUPER_ADMIN, ROLES.ADMIN)).toBe(true);
    expect(canAssignRole(ROLES.SUPER_ADMIN, ROLES.STAFF)).toBe(true);
    expect(canAssignRole(ROLES.SUPER_ADMIN, ROLES.CUSTOMER)).toBe(true);
  });

  it("allows admin to assign staff or customer", () => {
    expect(canAssignRole(ROLES.ADMIN, ROLES.STAFF)).toBe(true);
    expect(canAssignRole(ROLES.ADMIN, ROLES.CUSTOMER)).toBe(true);
  });

  it("never allows admin to grant admin or super_admin (privilege escalation)", () => {
    expect(canAssignRole(ROLES.ADMIN, ROLES.ADMIN)).toBe(false);
    expect(canAssignRole(ROLES.ADMIN, ROLES.SUPER_ADMIN)).toBe(false);
  });

  it("never allows staff or customer to assign any role", () => {
    for (const target of Object.values(ROLES)) {
      expect(canAssignRole(ROLES.STAFF, target)).toBe(false);
      expect(canAssignRole(ROLES.CUSTOMER, target)).toBe(false);
    }
  });
});

describe("DASHBOARD_READ (دکمه «پنل مدیریت» در حساب من)", () => {
  // باید با مرز واقعی `(dashboard)/dashboard/layout.tsx` یکی بماند: همه جز مشتری.
  it("همه نقش‌های پنل را دارد و مشتری را نه", () => {
    const allowed = Object.values(ROLES).filter((role) =>
      roleHasPermission(role, PERMISSIONS.DASHBOARD_READ),
    );
    expect(allowed.sort()).toEqual([ROLES.ADMIN, ROLES.STAFF, ROLES.SUPER_ADMIN].sort());
  });
});

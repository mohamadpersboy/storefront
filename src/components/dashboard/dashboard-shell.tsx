"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu, X, LogOut, ChevronDown, Store } from "lucide-react";
import {
  dashboardNavBottom,
  dashboardNavGroups,
  dashboardNavTop,
  findActiveNavGroupId,
  isNavItemActive,
  type DashboardNavItem,
} from "@/lib/constants/dashboard-nav";
import { disablePushBeforeLogout } from "@/lib/pwa/push-client";
import { cn } from "@/lib/utils/cn";
import type { Role } from "@/lib/constants/rbac";
import { ROLE_LABELS as roleLabels } from "@/lib/constants/role-labels";

const DRAWER_TRANSITION_MS = 250;

function NavLink({
  item,
  pathname,
  nested = false,
  onNavigate,
}: {
  item: DashboardNavItem;
  pathname: string;
  nested?: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const isActive = isNavItemActive(item.href, pathname);
  const spacing = nested ? "py-2" : "py-2.5";

  if (!item.enabled) {
    return (
      <span
        className={cn(
          "flex cursor-not-allowed items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 text-sm text-muted-foreground/70",
          spacing,
        )}
        title="این بخش هنوز آماده نشده است"
      >
        <span className="flex items-center gap-3">
          <Icon className="size-[18px]" strokeWidth={1.75} />
          {item.label}
        </span>
        <span className="rounded-[var(--radius-sm)] bg-surface-subtle px-1.5 py-0.5 text-[10px]">
          به‌زودی
        </span>
      </span>
    );
  }

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-[var(--radius-md)] px-3 text-sm font-medium transition-colors",
        spacing,
        isActive
          ? "bg-primary-soft text-primary"
          : "text-foreground/80 hover:bg-surface-subtle hover:text-foreground",
      )}
    >
      <Icon className="size-[18px]" strokeWidth={1.75} />
      {item.label}
    </Link>
  );
}

/**
 * منوی گروه‌بندی‌شده: هر بار یک گروه باز است و با رفتن به هر صفحه،
 * گروه همان صفحه باز می‌شود. وسط منو اسکرول دارد؛ «کاربران» و
 * «تنظیمات» پایین و همیشه در دیدند. والد باید `flex flex-col` با
 * ارتفاع محدود باشد.
 */
function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const baseId = useId();
  const activeGroupId = findActiveNavGroupId(pathname);
  const [openGroupId, setOpenGroupId] = useState(activeGroupId);
  const [lastPathname, setLastPathname] = useState(pathname);

  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    if (activeGroupId) setOpenGroupId(activeGroupId);
  }

  return (
    <nav aria-label="منوی پنل" className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-3 pb-3">
        {dashboardNavTop.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
        ))}

        {dashboardNavGroups.map((group) => {
          const isOpen = openGroupId === group.id;
          const containsCurrentPage = activeGroupId === group.id;
          const panelId = `${baseId}-${group.id}`;
          const Icon = group.icon;

          return (
            <div key={group.id} className="shrink-0">
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenGroupId(isOpen ? null : group.id)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-sm font-medium transition-colors hover:bg-surface-subtle",
                  containsCurrentPage ? "text-primary" : "text-foreground/80 hover:text-foreground",
                )}
              >
                <Icon className="size-[18px]" strokeWidth={1.75} />
                {group.label}
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "mr-auto size-4 text-muted transition-transform duration-200 motion-reduce:transition-none",
                    isOpen && "rotate-180",
                  )}
                />
              </button>

              <div
                id={panelId}
                inert={!isOpen}
                className={cn(
                  "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
                  isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                )}
              >
                <div className="overflow-hidden">
                  <div className="mr-5 mt-1 flex flex-col gap-0.5 border-r border-border pr-2">
                    {group.items.map((item) => (
                      <NavLink
                        key={item.href}
                        item={item}
                        pathname={pathname}
                        nested
                        onNavigate={onNavigate}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex shrink-0 flex-col gap-1 border-t border-border px-3 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
        {dashboardNavBottom.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
        ))}
      </div>
    </nav>
  );
}

function BrandMark() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2 px-4 py-5">
      <span className="flex size-8 items-center justify-center rounded-[var(--radius-md)] bg-primary text-sm font-bold text-primary-foreground">
        س
      </span>
      <span className="text-sm font-semibold text-foreground">
        فرش سقطچی
      </span>
    </Link>
  );
}

interface SessionUser {
  fullName: string | null;
  phoneNumber: string;
  role: Role;
}

export function DashboardShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: SessionUser;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!userMenuOpen) return;

    function handleClickOutside(e: MouseEvent) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setUserMenuOpen(false);
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [userMenuOpen]);

  function openDrawer() {
    setDrawerMounted(true);
    // Mount in the closed position first, then flip to open on the
    // next frame — otherwise React/CSS commit both the mount and the
    // "open" transform classes in the same paint and there's nothing
    // to transition from, so the drawer would just pop in instantly.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setMobileOpen(true));
    });
  }

  function closeDrawer() {
    setMobileOpen(false);
  }

  // Keep the drawer mounted for the duration of the closing transition
  // instead of unmounting it the instant mobileOpen flips to false —
  // otherwise there's nothing left in the DOM to animate.
  useEffect(() => {
    if (mobileOpen || !drawerMounted) return;
    const timeout = setTimeout(
      () => setDrawerMounted(false),
      DRAWER_TRANSITION_MS,
    );
    return () => clearTimeout(timeout);
  }, [mobileOpen, drawerMounted]);

  const displayName = user.fullName || user.phoneNumber;
  const initials = displayName.slice(0, 2);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await disablePushBeforeLogout();
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <div className="min-h-screen bg-surface-subtle">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 right-0 hidden w-64 flex-col border-l border-border bg-surface lg:flex">
        <BrandMark />
        <NavList />
      </aside>

      {/* Mobile drawer */}
      {drawerMounted ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className={cn(
              "absolute inset-0 bg-black/40 transition-opacity duration-[250ms] ease-out",
              mobileOpen ? "opacity-100" : "opacity-0",
            )}
            onClick={() => closeDrawer()}
            aria-hidden="true"
          />
          <aside
            className={cn(
              "absolute inset-y-0 right-0 flex w-72 flex-col bg-surface shadow-lg transition-transform duration-[250ms] ease-out",
              mobileOpen ? "translate-x-0" : "translate-x-full",
            )}
          >
            <div className="flex items-center justify-between px-4 py-4">
              <BrandMark />
              <button
                onClick={() => closeDrawer()}
                aria-label="بستن منو"
                className="flex size-9 items-center justify-center rounded-[var(--radius-md)] text-muted hover:bg-surface-subtle"
              >
                <X className="size-5" />
              </button>
            </div>
            <NavList onNavigate={() => closeDrawer()} />
          </aside>
        </div>
      ) : null}

      {/* Main column */}
      <div className="lg:mr-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-surface px-4 lg:px-6">
          <button
            onClick={() => openDrawer()}
            aria-label="باز کردن منو"
            className="flex size-9 items-center justify-center rounded-[var(--radius-md)] text-muted hover:bg-surface-subtle lg:hidden"
          >
            <Menu className="size-5" />
          </button>

          <h1 className="hidden text-sm font-semibold text-foreground lg:block">
            داشبورد
          </h1>

          <div ref={userMenuRef} className="relative mr-auto">
            <button
              onClick={() => setUserMenuOpen((v) => !v)}
              className="flex items-center gap-2 rounded-[var(--radius-md)] px-2 py-1.5 hover:bg-surface-subtle"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                {initials}
              </span>
              <span className="hidden flex-col items-start sm:flex">
                <span className="text-sm font-medium leading-tight text-foreground">
                  {displayName}
                </span>
                <span className="text-[11px] leading-tight text-muted">
                  {roleLabels[user.role]}
                </span>
              </span>
              <ChevronDown className="size-4 text-muted" />
            </button>

            {userMenuOpen ? (
              <div className="absolute left-0 top-full mt-2 w-44 rounded-[var(--radius-md)] border border-border bg-surface py-1 shadow-md">
                <Link
                  href="/"
                  onClick={() => setUserMenuOpen(false)}
                  className="flex w-full items-center gap-2 px-3 py-2 text-right text-sm text-foreground hover:bg-surface-subtle"
                >
                  <Store className="size-4" />
                  بازگشت به سایت
                </Link>
                <button
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="flex w-full items-center gap-2 px-3 py-2 text-right text-sm text-danger hover:bg-red-50 disabled:opacity-60"
                >
                  <LogOut className="size-4" />
                  {loggingOut ? "در حال خروج..." : "خروج از حساب"}
                </button>
              </div>
            ) : null}
          </div>
        </header>

        <main className="p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}

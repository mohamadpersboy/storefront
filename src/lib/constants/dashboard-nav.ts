import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Package,
  FolderTree,
  Award,
  ShoppingCart,
  Users,
  UserCog,
  BadgePercent,
  Sparkles,
  Ticket,
  Wallet,
  Settings,
  Landmark,
  Bell,
  MessageSquare,
  TriangleAlert,
  ShoppingBag,
  Boxes,
  ChartColumn,
  Tags,
  Banknote,
  Megaphone,
  Gift,
  ThumbsUp,
} from "lucide-react";

export interface DashboardNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** false = route exists but backend not implemented yet → shown as "به‌زودی" */
  enabled: boolean;
}

export interface DashboardNavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  items: DashboardNavItem[];
}

/** بالای منو، بیرون از گروه‌ها. */
export const dashboardNavTop: DashboardNavItem[] = [
  { label: "داشبورد", href: "/dashboard", icon: LayoutDashboard, enabled: true },
];

/** گروه‌های بازشوی وسط منو. بخش تازه پنل در یکی از همین گروه‌ها می‌آید. */
export const dashboardNavGroups: DashboardNavGroup[] = [
  {
    id: "sales",
    label: "فروش",
    icon: ShoppingBag,
    items: [
      { label: "سفارش‌ها", href: "/dashboard/orders", icon: ShoppingCart, enabled: true },
      { label: "مشتریان", href: "/dashboard/customers", icon: Users, enabled: true },
    ],
  },
  {
    id: "catalog",
    label: "کالا",
    icon: Boxes,
    items: [
      { label: "محصولات", href: "/dashboard/products", icon: Package, enabled: true },
      { label: "دسته‌بندی‌ها", href: "/dashboard/categories", icon: FolderTree, enabled: true },
      { label: "برندها", href: "/dashboard/brands", icon: Award, enabled: true },
      { label: "پیشنهاد فروشنده", href: "/dashboard/seller-picks", icon: ThumbsUp, enabled: true },
      { label: "آمار محصولات", href: "/dashboard/product-stats", icon: ChartColumn, enabled: true },
    ],
  },
  {
    id: "discounts",
    label: "تخفیف",
    icon: Tags,
    items: [
      { label: "تخفیف‌ها", href: "/dashboard/discounts", icon: BadgePercent, enabled: true },
      { label: "کدهای تخفیف", href: "/dashboard/coupons", icon: Ticket, enabled: true },
      { label: "تخفیف‌های شگفت‌انگیز", href: "/dashboard/amazing-offers", icon: Sparkles, enabled: true },
    ],
  },
  {
    id: "finance",
    label: "مالی",
    icon: Banknote,
    items: [
      { label: "درخواست‌های برداشت", href: "/dashboard/wallets/withdrawals", icon: Wallet, enabled: true },
      { label: "پاداش دعوت", href: "/dashboard/referral-rewards", icon: Gift, enabled: true },
      { label: "نیازمند بررسی دستی", href: "/dashboard/manual-review", icon: TriangleAlert, enabled: true },
      { label: "چک‌های دریافتی", href: "/dashboard/checks", icon: Landmark, enabled: true },
    ],
  },
  {
    id: "communication",
    label: "ارتباط",
    icon: Megaphone,
    items: [
      { label: "اطلاع‌رسانی", href: "/dashboard/notifications", icon: Bell, enabled: true },
      { label: "نظرات", href: "/dashboard/reviews", icon: MessageSquare, enabled: true },
    ],
  },
];

/** پایین منو، همیشه در دید (بیرون از بخش اسکرول‌شونده). */
export const dashboardNavBottom: DashboardNavItem[] = [
  { label: "کاربران", href: "/dashboard/users", icon: UserCog, enabled: true },
  { label: "تنظیمات", href: "/dashboard/settings", icon: Settings, enabled: true },
];

/** «داشبورد» فقط روی خود صفحه اول فعال است؛ بقیه روی زیرصفحه‌هایشان هم. */
export function isNavItemActive(href: string, pathname: string): boolean {
  if (pathname === href) return true;
  return href !== "/dashboard" && pathname.startsWith(`${href}/`);
}

/** گروهی که صفحه فعلی در آن است؛ `null` یعنی صفحه بیرون از گروه‌هاست. */
export function findActiveNavGroupId(pathname: string): string | null {
  const group = dashboardNavGroups.find((candidate) =>
    candidate.items.some((item) => isNavItemActive(item.href, pathname)),
  );
  return group?.id ?? null;
}

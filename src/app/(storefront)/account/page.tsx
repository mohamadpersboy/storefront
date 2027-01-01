import { redirect } from "next/navigation";
import Link from "next/link";
import {
  LayoutDashboard,
  Package,
  Ticket,
  Wallet as WalletIcon,
  MapPin,
  CreditCard,
  Pencil,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth/current-user";
import { connectToDatabase } from "@/lib/db/connect";
import { Order } from "@/models/Order";
import { Wallet } from "@/models/Wallet";
import { countUsableCoupons } from "@/lib/storefront/get-user-coupons";
import { WithdrawalRequest } from "@/models/WithdrawalRequest";
import { Address } from "@/models/Address";
import { CustomerBankAccount } from "@/models/CustomerBankAccount";
import { getReferralSettings, isReferralProgramActive } from "@/models/ReferralSettings";
import { PERMISSIONS, roleHasPermission } from "@/lib/constants/rbac";
import { ROLE_LABELS } from "@/lib/constants/role-labels";
import { formatTomanGlyph } from "@/lib/utils/format";
import { PageHeader } from "@/components/storefront/page-header";
import { AccountNavRow } from "@/components/storefront/account-nav-row";
import { ReferralAccountBanner } from "@/components/storefront/referral-account-banner";
import { PushToggle } from "@/components/storefront/push-toggle";
import { AccountLogoutButton } from "@/components/storefront/account-logout-button";

/**
 * صفحه «حساب من» Storefront.
 *
 * این صفحه همیشه Auth می‌خواهد (برخلاف صفحه اصلی که برای همه باز
 * است) — دقیقاً هم‌الگو با مرز Authorization واقعی در
 * `(dashboard)/dashboard/layout.tsx`: `getCurrentUser()` مستقیم چک
 * می‌شود، نه فقط یک Middleware/proxy خوش‌بینانه.
 *
 * **«آدرس‌های من» و «اطلاعات بانکی»** ابتدا در نسخه اول این صفحه
 * عمداً حذف شده بودند چون پشت هیچ Model واقعی نبودند؛ حالا هر دو
 * یک Model/API مستقل خودشان را دارند (`models/Address.ts` و
 * `models/CustomerBankAccount.ts` — دلیل طراحی هرکدام داخل همان
 * فایل‌ها مستند شده) و اینجا هم به داده واقعی وصل‌اند، نه Mock.
 *
 * **بنر دعوت‌دوستان** اکنون اضافه شده (`/account/referral`) — سیستم
 * Referral کامل (کد دعوت فعال بعد از اولین خرید، پاداش بعد از
 * اولین خرید دعوت‌شده، تنظیمات در Dashboard) ساخته شد؛ نگاه کنید
 * `src/models/Referral.ts`/`ReferralSettings.ts`. طبق رفرنس بصری
 * دقیق کارفرما، این یک بنر گرادیانی تمام‌عرض بالای صفحه است
 * (`ReferralAccountBanner`)، نه یک ردیف ساده داخل لیست — و فقط وقتی
 * `ReferralSettings.enabled` باشد نمایش داده می‌شود، هم‌الگو با اصل
 * «FreeShippingBanner فقط وقتی فعال است دیده می‌شود».
 *
 * هیچ Badge با عدد ساختگی نمایش داده نمی‌شود — طبق همان اصل
 * رعایت‌شده در Bottom Bar (شمارنده سبد خرید صفر واقعی): وقتی عددی
 * معنا ندارد یا صفر است (مثلاً درخواست برداشت در انتظار)، Badge اصلاً
 * پاس داده نمی‌شود.
 *
 * `/account/coupons` همه کدهای تخفیف قابل نمایش مشتری را نشان می‌دهد
 * (`get-user-coupons.ts`)؛ Badge آن تعداد کدهای قابل استفاده است.
 * `/account/addresses`، `/account/bank-info`، و `/account/wallet`
 * (با شارژ/درخواست تسویه) هم ساخته شده‌اند — دیگر لینک بدون مقصدی
 * در این صفحه باقی نمانده.
 */
export default async function AccountPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login?redirect=/account");
  }

  await connectToDatabase();

  const [
    ordersCount,
    wallet,
    usableCouponsCount,
    pendingWithdrawalsCount,
    addressesCount,
    bankAccount,
    referralSettings,
  ] = await Promise.all([
    Order.countDocuments({ customer: user._id }),
    Wallet.findOne({ user: user._id }).lean(),
    countUsableCoupons(String(user._id)),
    WithdrawalRequest.countDocuments({ user: user._id, status: "pending" }),
    Address.countDocuments({ user: user._id }),
    CustomerBankAccount.findOne({ user: user._id }).lean(),
    getReferralSettings().catch(() => null),
  ]);

  const displayName = user.fullName || user.phoneNumber;
  const initials = displayName.slice(0, 2);
  const showRoleBadge = user.role !== "customer";
  const canOpenDashboard = roleHasPermission(user.role, PERMISSIONS.DASHBOARD_READ);
  const walletBalance = wallet?.balance ?? 0;

  return (
    <div>
      <PageHeader title="حساب من" />

      <div className="space-y-6 px-4 py-4 tab:px-6">
        {/* پروفایل */}
        <section className="relative rounded-[var(--radius-lg)] border border-black/5 bg-white p-4">
          <Link
            href="/account/edit-profile"
            aria-label="ویرایش اطلاعات کاربری"
            className="absolute left-3 top-3 flex size-8 items-center justify-center rounded-full bg-gray-100 text-gray-500 active:bg-gray-200"
          >
            <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          </Link>
          <div className="flex items-center gap-3">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary)] text-lg font-bold text-white">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-bold text-[var(--sf-ink)]">
                {displayName}
              </p>
              <p className="text-xs text-[var(--sf-ink)]/50">{user.phoneNumber}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {showRoleBadge && (
                  <span className="rounded-full bg-[var(--color-primary)]/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-primary)]">
                    {ROLE_LABELS[user.role]}
                  </span>
                )}
                <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-[var(--sf-ink)]/70">
                  {ordersCount.toLocaleString("fa-IR")} سفارش
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ورود به پنل — در PWA نوار آدرس نیست و راه دیگری به پنل وجود ندارد */}
        {canOpenDashboard && (
          <div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-primary)]/20 bg-white">
            <AccountNavRow
              href="/dashboard"
              icon={LayoutDashboard}
              iconClassName="bg-[var(--color-primary)]/10 text-[var(--color-primary)]"
              title="پنل مدیریت"
              subtitle="ورود به داشبورد فروشگاه"
            />
          </div>
        )}

        {/* بنر دعوت دوستان — فقط وقتی از Dashboard فعال شده باشد */}
        {isReferralProgramActive(referralSettings) && <ReferralAccountBanner />}

        {/* خرید و سفارش‌ها */}
        <section>
          <h2 className="mb-2 px-1 text-xs font-bold text-[var(--sf-ink)]/50">
            خرید و سفارش‌ها
          </h2>
          <div className="divide-y divide-black/5 overflow-hidden rounded-[var(--radius-lg)] border border-black/5 bg-white">
            <AccountNavRow
              href="/orders"
              icon={Package}
              iconClassName="bg-blue-50 text-blue-600"
              title="سفارش‌های من"
              subtitle="پیگیری و تاریخچه سفارش‌ها"
              badge={ordersCount}
            />
            <AccountNavRow
              href="/account/coupons"
              icon={Ticket}
              iconClassName="bg-amber-50 text-amber-600"
              title="کدهای تخفیف من"
              subtitle="کدهای فعال و استفاده‌شده"
              badge={usableCouponsCount}
            />
            <AccountNavRow
              href="/account/addresses"
              icon={MapPin}
              iconClassName="bg-teal-50 text-teal-600"
              title="آدرس‌های من"
              subtitle="مدیریت آدرس‌های تحویل"
              badge={addressesCount}
            />
          </div>
        </section>

        {/* مالی */}
        <section>
          <h2 className="mb-2 px-1 text-xs font-bold text-[var(--sf-ink)]/50">
            مالی
          </h2>
          <div className="divide-y divide-black/5 overflow-hidden rounded-[var(--radius-lg)] border border-black/5 bg-white">
            <AccountNavRow
              href="/account/wallet"
              icon={WalletIcon}
              iconClassName="bg-emerald-50 text-emerald-600"
              title="کیف پول من"
              subtitle={`موجودی: ${formatTomanGlyph(walletBalance)}`}
              badge={pendingWithdrawalsCount || undefined}
              badgeVariant="attention"
            />
            <AccountNavRow
              href="/account/bank-info"
              icon={CreditCard}
              iconClassName="bg-violet-50 text-violet-600"
              title="اطلاعات بانکی"
              subtitle={bankAccount ? "شماره کارت/شبا ثبت شده" : "هنوز ثبت نشده"}
            />
          </div>
        </section>

        <PushToggle />

        <AccountLogoutButton />
      </div>
    </div>
  );
}

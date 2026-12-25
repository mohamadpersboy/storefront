import { redirect } from "next/navigation";
import Link from "next/link";
import { Gift, Lock, Users, ShoppingBag, Wallet } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/current-user";
import { connectToDatabase } from "@/lib/db/connect";
import { getReferralSettings, isReferralProgramActive } from "@/models/ReferralSettings";
import { getReferralPageData, type ReferralInviteeSummary } from "@/lib/storefront/get-referral-summary";
import { env } from "@/config/env";
import { PageHeader } from "@/components/storefront/page-header";
import { formatTomanGlyph, formatNumber, toPersianDigits } from "@/lib/utils/format";
import { ReferralCodeCard } from "@/components/storefront/referral-code-card";

/**
 * صفحهٔ «دعوت دوستان» Storefront — طبق درخواست صریح کارفرما و رفرنس
 * بصری ایشان (فقط برای ساختار Layout استفاده شد، نه رنگ/سبک —
 * هم‌الگو با یادداشت مشابه دربارهٔ رفرنس‌های persboy.ir؛ گرادیان
 * بنفش رفرنس با `--sf-accent` آبی/نیوی خودمان جایگزین شد).
 *
 * - کد دعوت بعد از اولین خرید خود کاربر فعال می‌شود.
 * - پاداش درصدی از هر خرید تحویل‌شده دوستان است و هر ماه با تأیید
 *   مالک به کیف پول می‌رود (`lib/referrals`).
 * - اینجا فقط پاداش هر دوست دیده می‌شود، نه مبلغ خرید او. درصد هم
 *   نوشته نمی‌شود، چون مبلغ خرید از روی آن به دست می‌آید.
 */
export default async function ReferralPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?redirect=/account/referral");
  }

  await connectToDatabase();
  const settings = await getReferralSettings();

  if (!isReferralProgramActive(settings)) {
    return (
      <div>
        <PageHeader title="دعوت دوستان" />
        <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-gray-100 text-gray-400">
            <Gift className="size-6" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <p className="text-sm font-medium text-[var(--sf-ink)]">
            این قابلیت فعلاً در دسترس نیست
          </p>
        </div>
      </div>
    );
  }

  const data = await getReferralPageData(user.id, user.referralCode ?? null);
  const inviteUrl = data.referralCode
    ? new URL(`/r/${data.referralCode}`, env.NEXT_PUBLIC_APP_URL).toString()
    : null;

  return (
    <div>
      <PageHeader title="دعوت دوستان" />

      <div className="space-y-5 px-4 py-4 tab:px-6">
        {/* بنر معرفی */}
        <section className="rounded-[var(--radius-lg)] bg-gradient-to-br from-[var(--sf-accent)] to-[var(--sf-ink-soft)] p-6 text-center text-white">
          <span className="mx-auto mb-3 flex size-14 items-center justify-center rounded-[var(--radius-md)] bg-white/15">
            <Gift className="size-7" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <h2 className="text-lg font-bold">دوستاتو دعوت کن، هدیه بگیر!</h2>
          <p className="mt-2 text-sm text-white/85">
            از هر خرید دوستانی که با کد شما ثبت‌نام کنند پاداش می‌گیرید. پاداش
            هر ماه به کیف پول شما واریز می‌شود.
          </p>
        </section>

        {/* کد رفرال — فعال یا قفل */}
        {data.referralCode && inviteUrl ? (
          <ReferralCodeCard code={data.referralCode} inviteUrl={inviteUrl} />
        ) : (
          <section className="flex flex-col items-center gap-3 rounded-[var(--radius-lg)] border border-dashed border-black/10 bg-white px-6 py-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-500">
              <Lock className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <p className="text-sm font-bold text-[var(--sf-ink)]">
              کد و لینک دعوت هنوز فعال نشده
            </p>
            <p className="text-xs text-[var(--sf-ink)]/60">
              برای دریافت کد و لینک دعوت اختصاصی، ابتدا اولین خرید خودتان
              را تکمیل کنید.
            </p>
            <Link
              href="/"
              className="mt-1 flex items-center gap-2 rounded-full bg-[var(--sf-accent)] px-5 py-2.5 text-sm font-bold text-white active:bg-[var(--sf-accent-hover)]"
            >
              <ShoppingBag className="size-4" strokeWidth={2} aria-hidden="true" />
              شروع خرید
            </Link>
          </section>
        )}

        {/* پاداش آخرین دوره */}
        <section className="rounded-[var(--radius-lg)] border border-black/5 bg-white p-4">
          <div className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-emerald-50 text-emerald-600">
              <Wallet className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-[var(--sf-ink)]/50">پاداش {data.period.label}</p>
              <p className="mt-0.5 text-lg font-bold text-[var(--sf-ink)]">
                {formatTomanGlyph(data.period.total)}
              </p>
            </div>
            {data.period.total > 0 && (
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                  data.period.isPaid ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"
                }`}
              >
                {data.period.isPaid ? "واریز شد" : "در انتظار پرداخت"}
              </span>
            )}
          </div>
          <p className="mt-3 border-t border-black/5 pt-3 text-xs leading-6 text-[var(--sf-ink)]/50">
            فقط سفارش‌هایی حساب می‌شوند که تا پایان این دوره تحویل شده‌اند. سفارش‌های بعدی در ماه
            آینده حساب می‌شوند.
          </p>
        </section>

        {/* دوستان */}
        <section>
          <h2 className="mb-2 flex items-center gap-1.5 px-1 text-xs font-bold text-[var(--sf-ink)]/50">
            <Users className="size-3.5" strokeWidth={2} aria-hidden="true" />
            دوستان شما ({formatNumber(data.invitees.length)} نفر)
          </h2>
          {data.invitees.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-[var(--radius-lg)] border border-black/5 bg-white px-6 py-10 text-center">
              <span className="text-2xl" aria-hidden="true">
                🎁
              </span>
              <p className="text-sm text-[var(--sf-ink)]/60">
                هنوز کسی با کد شما ثبت‌نام نکرده
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/5 overflow-hidden rounded-[var(--radius-lg)] border border-black/5 bg-white">
              {data.invitees.map((invitee) => (
                <InviteeRow key={invitee.id} invitee={invitee} />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function InviteeRow({ invitee }: { invitee: ReferralInviteeSummary }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-bold text-gray-500">
        {toPersianDigits(invitee.displayName.slice(0, 2))}
      </span>
      <p className="min-w-0 flex-1 truncate text-sm text-[var(--sf-ink)]">
        <bdi>{toPersianDigits(invitee.displayName)}</bdi>
      </p>
      {invitee.reward > 0 ? (
        <span className="shrink-0 text-sm font-bold text-emerald-600">
          {formatTomanGlyph(invitee.reward)}
        </span>
      ) : (
        <span className="shrink-0 text-[11px] text-[var(--sf-ink)]/40">بدون پاداش در این دوره</span>
      )}
    </div>
  );
}

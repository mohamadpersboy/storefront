import { ReferralRewardsManager } from "@/components/referrals/referral-rewards-manager";

export default function ReferralRewardsPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold text-foreground">پاداش دعوت</h1>
        <p className="mt-1 text-sm text-muted">
          پاداش خرید دوستان دعوت‌شده. فقط سفارش‌های تحویل‌شده حساب می‌شوند و پول بعد از تأیید شما به کیف پول‌ها می‌رود.
        </p>
      </div>
      <ReferralRewardsManager />
    </div>
  );
}

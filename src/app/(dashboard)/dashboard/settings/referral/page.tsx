import { ReferralSettingsForm } from "@/components/settings/referral-settings-form";

export default function ReferralSettingsPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold text-foreground">دعوت دوستان</h1>
        <p className="mt-1 text-sm text-muted">
          درصد پاداش از خرید دوستان، مدت آن و سقف تعداد دعوت هر کاربر
        </p>
      </div>
      <ReferralSettingsForm />
    </div>
  );
}

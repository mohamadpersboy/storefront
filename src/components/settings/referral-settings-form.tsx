"use client";

import { useEffect, useState } from "react";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { digitsOnly, toEnglishDigits, toPersianDigits } from "@/lib/utils/format";

interface Settings {
  enabled: boolean;
  /** متن خام ورودی با رقم انگلیسی؛ خالی یعنی نامحدود. */
  maxReferralsPerUser: string;
  rewardPercentage: string;
  /** خالی یعنی همیشه. */
  rewardMonths: string;
  totalReferrals: number;
}

const toText = (value: number | null) => (value === null ? "" : String(value));
const toNumberOrNull = (text: string) => (text === "" ? null : Number(text));

/** رقم فارسی و ممیز فارسی را می‌پذیرد و فقط عدد با یک ممیز نگه می‌دارد. */
function decimalText(value: string): string {
  const [whole, ...rest] = toEnglishDigits(value)
    .replace(/[٫,/]/g, ".")
    .replace(/[^0-9.]/g, "")
    .split(".");
  return rest.length > 0 ? `${whole}.${rest.join("")}` : whole!;
}

export function ReferralSettingsForm() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/v1/referral-settings")
      .then((res) => res.json())
      .then((body) => {
        if (body.success) {
          setSettings({
            enabled: body.data.enabled,
            maxReferralsPerUser: toText(body.data.maxReferralsPerUser),
            rewardPercentage: body.data.rewardPercentage > 0 ? toText(body.data.rewardPercentage) : "",
            rewardMonths: toText(body.data.rewardMonths),
            totalReferrals: body.data.totalReferrals,
          });
        } else setError(body.message ?? "خطا در دریافت تنظیمات");
      })
      .catch(() => setError("ارتباط با سرور برقرار نشد"));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/referral-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: settings.enabled,
          maxReferralsPerUser: toNumberOrNull(settings.maxReferralsPerUser),
          rewardPercentage: Number(settings.rewardPercentage) || 0,
          rewardMonths: toNumberOrNull(settings.rewardMonths),
        }),
      });
      const body = await res.json();
      if (!res.ok || !body.success) {
        setError(body.errors?.rewardPercentage?.[0] ?? body.errors?.rewardMonths?.[0] ?? body.message ?? "خطا در ذخیره تنظیمات");
        setSavedAt(null);
        return;
      }
      setSavedAt(Date.now());
    } catch {
      setError("ارتباط با سرور برقرار نشد");
    } finally {
      setSaving(false);
    }
  }

  if (!settings) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 p-5">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </CardContent>
      </Card>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Card>
        <CardHeader
          title="دعوت دوستان"
          description="اگر فعال باشد، کد رفرال هر مشتری بعد از اولین خرید خودش فعال می‌شود و می‌تواند دوستانش را دعوت کند"
        />
        <CardContent className="flex flex-col gap-4">
          <label className="flex w-fit items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
              className="size-4 rounded border-border"
            />
            فعال باشد
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-muted">
                حداکثر تعداد دعوت هر کاربر (خالی = نامحدود)
              </label>
              <Input
                type="text"
                inputMode="numeric"
                disabled={!settings.enabled}
                value={toPersianDigits(settings.maxReferralsPerUser)}
                onChange={(e) => setSettings({ ...settings, maxReferralsPerUser: digitsOnly(e.target.value) })}
                placeholder="نامحدود"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-muted">درصد پاداش از هر خرید دوستان</label>
              <Input
                type="text"
                inputMode="decimal"
                disabled={!settings.enabled}
                value={toPersianDigits(settings.rewardPercentage)}
                onChange={(e) => setSettings({ ...settings, rewardPercentage: decimalText(e.target.value) })}
                placeholder="مثلاً ۲.۵"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-muted">
                خرید هر دوست تا چند ماه پاداش دارد (خالی = همیشه)
              </label>
              <Input
                type="text"
                inputMode="numeric"
                disabled={!settings.enabled}
                value={toPersianDigits(settings.rewardMonths)}
                onChange={(e) => setSettings({ ...settings, rewardMonths: digitsOnly(e.target.value) })}
                placeholder="همیشه"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <p className="text-xs leading-6 text-muted">
        پاداش از مبلغ کالاها بعد از تخفیف و بدون هزینه ارسال حساب می‌شود. مدت از روز ثبت‌نام دوست
        شمرده می‌شود. تغییر درصد و مدت روی همه دوره‌هایی که هنوز واریز نشده‌اند اثر دارد. تأیید و
        واریز ماهانه در صفحه «پاداش دعوت» است. تا امروز{" "}
        {settings.totalReferrals.toLocaleString("fa-IR")} دعوت ثبت شده است.
      </p>

      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {savedAt ? <p className="text-sm text-green-700">تنظیمات ذخیره شد.</p> : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={saving}>
          {saving ? "در حال ذخیره..." : "ذخیره تنظیمات"}
        </Button>
      </div>
    </form>
  );
}

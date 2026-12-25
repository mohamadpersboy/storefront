"use client";

import { useState } from "react";
import { CircleCheck, Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeReferralCode } from "@/lib/referrals/pending-code";

export interface WelcomeInfo {
  referralEnabled: boolean;
  /** کد لینک دعوت همراه ثبت‌نام ثبت شد. */
  referralApplied: boolean;
}

/** فقط بعد از اولین ورود. هر دو فیلد اختیاری‌اند و «فعلاً نه» همیشه کار می‌کند. */
export function WelcomeForm({
  info,
  linkCode,
  onDone,
}: {
  info: WelcomeInfo;
  linkCode: string | null;
  onDone: () => void;
}) {
  const askForCode = info.referralEnabled && !info.referralApplied;
  const [fullName, setFullName] = useState("");
  const [referralCode, setReferralCode] = useState(linkCode ?? "");
  const [errors, setErrors] = useState<{ fullName?: string; referralCode?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      ...(fullName.trim() ? { fullName: fullName.trim() } : {}),
      ...(askForCode && referralCode ? { referralCode } : {}),
    };
    if (Object.keys(body).length === 0) return onDone();

    setErrors({});
    setLoading(true);
    try {
      const res = await fetch("/api/v1/account/welcome", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (res.ok && json.success) return onDone();
      const fields = json.errors ?? {};
      setErrors({
        fullName: fields.fullName?.[0],
        referralCode: fields.referralCode?.[0],
        form: fields.fullName || fields.referralCode ? undefined : (json.message ?? "خطایی رخ داد"),
      });
    } catch {
      setErrors({ form: "ارتباط با سرور برقرار نشد" });
    }
    setLoading(false);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <label htmlFor="fullName" className="mb-1.5 block text-xs font-medium text-foreground/80">
          نام و نام خانوادگی
        </label>
        <Input
          id="fullName"
          autoComplete="name"
          maxLength={100}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
        />
        {errors.fullName ? <p className="mt-1.5 text-xs text-danger">{errors.fullName}</p> : null}
      </div>

      {info.referralApplied ? (
        <p className="flex items-center gap-2 rounded-[var(--radius-md)] bg-success/10 px-3 py-2.5 text-xs font-medium text-success">
          <CircleCheck className="size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
          کد دعوت دوست شما ثبت شد
        </p>
      ) : null}

      {askForCode ? (
        <div>
          <label
            htmlFor="referralCode"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground/80"
          >
            <Gift className="size-3.5 text-primary" strokeWidth={2} aria-hidden="true" />
            کد دعوت (اگر دوستی شما را معرفی کرده)
          </label>
          <Input
            id="referralCode"
            dir="ltr"
            autoCapitalize="characters"
            autoComplete="off"
            value={referralCode}
            onChange={(e) => setReferralCode(normalizeReferralCode(e.target.value))}
            className="text-center font-bold tracking-[0.2em]"
          />
          {errors.referralCode ? (
            <p className="mt-1.5 text-xs text-danger">{errors.referralCode}</p>
          ) : (
            <p className="mt-1.5 text-[11px] text-muted">کد دعوت فقط همین حالا ثبت می‌شود.</p>
          )}
        </div>
      ) : null}

      {errors.form ? <p className="text-xs text-danger">{errors.form}</p> : null}
      <Button type="submit" disabled={loading} className="w-full">
        {loading ? "در حال ذخیره..." : "ذخیره و ادامه"}
      </Button>
      <button
        type="button"
        onClick={onDone}
        disabled={loading}
        className="min-h-9 text-xs text-muted hover:text-foreground"
      >
        فعلاً نه
      </button>
    </form>
  );
}

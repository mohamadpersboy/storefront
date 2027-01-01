"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoginHeader } from "@/components/auth/login-header";
import { WelcomeForm, type WelcomeInfo } from "@/components/auth/welcome-form";
import {
  clearPendingReferralCode,
  normalizeReferralCode,
  readPendingReferralCode,
  savePendingReferralCode,
} from "@/lib/referrals/pending-code";
import { claimPushAfterLogin } from "@/lib/pwa/push-client";
import { mergeGuestFavorites } from "@/lib/storefront/guest-favorites";
import { toPersianDigits } from "@/lib/utils/format";
import { OTP_CODE_REGEX, OTP_LENGTH } from "@/lib/auth/otp-constants";

type Step = "phone" | "otp" | "welcome";

const RESEND_COOLDOWN_SECONDS = 60;

export function OtpLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirect") ?? "/dashboard";
  const linkCode = normalizeReferralCode(searchParams.get("ref") ?? "");

  const [step, setStep] = useState<Step>("phone");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [welcome, setWelcome] = useState<{ info: WelcomeInfo; code: string | null } | null>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((c) => c - 1), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (linkCode) savePendingReferralCode(linkCode);
  }, [linkCode]);

  useEffect(() => {
    if (step === "otp") otpInputRef.current?.focus();
  }, [step]);

  async function requestOtp(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);

    if (!/^09\d{9}$/.test(phoneNumber)) {
      setError("شماره موبایل معتبر نیست");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber }),
      });
      const body = await res.json();

      if (!res.ok || !body.success) {
        setError(body.message ?? "خطایی رخ داد");
        return;
      }

      setStep("otp");
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch {
      setError("ارتباط با سرور برقرار نشد");
    } finally {
      setLoading(false);
    }
  }

  function finish() {
    router.push(redirectTo);
    router.refresh();
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!OTP_CODE_REGEX.test(code)) {
      setError(`کد تأیید باید ${toPersianDigits(OTP_LENGTH)} رقم باشد`);
      return;
    }

    const referralCode = linkCode || readPendingReferralCode();
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumber,
          code,
          ...(referralCode ? { referralCode } : {}),
        }),
      });
      const body = await res.json();

      if (!res.ok || !body.success) {
        setError(body.message ?? "کد تأیید نادرست است");
        return;
      }

      clearPendingReferralCode();
      await mergeGuestFavorites();
      await claimPushAfterLogin();
      if (body.data.welcome) {
        setWelcome({ info: body.data.welcome, code: referralCode });
        setStep("welcome");
        return;
      }
      finish();
    } catch {
      setError("ارتباط با سرور برقرار نشد");
    } finally {
      setLoading(false);
    }
  }

  if (step === "welcome" && welcome) {
    return (
      <>
        <LoginHeader title="خوش آمدید" description="حساب شما ساخته شد. تکمیل این فرم اختیاری است." />
        <WelcomeForm info={welcome.info} linkCode={welcome.code} onDone={finish} />
      </>
    );
  }

  if (step === "phone") {
    return (
      <form onSubmit={requestOtp} className="flex flex-col gap-4">
        <LoginHeader />
        {linkCode ? (
          <p className="-mt-2 flex items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-primary/5 px-3 py-2 text-xs font-medium text-primary">
            <Gift className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            با کد دعوت <bdi className="font-bold">{linkCode}</bdi> ثبت‌نام می‌کنید
          </p>
        ) : null}
        <div>
          <label
            htmlFor="phoneNumber"
            className="mb-1.5 block text-xs font-medium text-foreground/80"
          >
            شماره موبایل
          </label>
          <Input
            id="phoneNumber"
            inputMode="numeric"
            dir="ltr"
            placeholder="09xxxxxxxxx"
            value={phoneNumber}
            maxLength={11}
            onChange={(e) =>
              setPhoneNumber(e.target.value.replace(/[^\d]/g, ""))
            }
          />
        </div>
        {error ? <p className="text-xs text-danger">{error}</p> : null}
        <Button type="submit" disabled={loading} className="w-full">
          {loading ? "در حال ارسال..." : "دریافت کد تأیید"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={verifyOtp} className="flex flex-col gap-4">
      <LoginHeader />
      <div>
        <p className="mb-1.5 text-xs text-muted">
          کد ارسال‌شده به {toPersianDigits(phoneNumber)} را وارد کنید
        </p>
        <Input
          ref={otpInputRef}
          inputMode="numeric"
          dir="ltr"
          placeholder={"-".repeat(OTP_LENGTH)}
          autoComplete="one-time-code"
          value={code}
          maxLength={OTP_LENGTH}
          onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, ""))}
          className="text-center text-lg tracking-[0.5em]"
        />
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      <Button type="submit" disabled={loading} className="w-full">
        {loading ? "در حال بررسی..." : "ورود"}
      </Button>
      <button
        type="button"
        disabled={cooldown > 0}
        onClick={() => requestOtp()}
        className="text-xs text-primary disabled:cursor-not-allowed disabled:text-muted-foreground"
      >
        {cooldown > 0
          ? `ارسال مجدد کد تا ${toPersianDigits(cooldown)} ثانیه دیگر`
          : "ارسال مجدد کد"}
      </button>
      <button
        type="button"
        onClick={() => {
          setStep("phone");
          setCode("");
          setError(null);
        }}
        className="text-xs text-muted hover:text-foreground"
      >
        ویرایش شماره موبایل
      </button>
    </form>
  );
}

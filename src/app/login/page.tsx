import { Suspense } from "react";
import { LoginHeader } from "@/components/auth/login-header";
import { OtpLoginForm } from "@/components/auth/otp-login-form";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-[var(--radius-lg)] border border-border bg-surface p-6">
        <Suspense fallback={<LoginHeader />}>
          <OtpLoginForm />
        </Suspense>
      </div>
    </main>
  );
}

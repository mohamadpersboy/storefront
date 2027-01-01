export default function InvoiceNotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="text-xl font-bold text-foreground">این فاکتور پیدا نشد</p>
      {/* بارگذاری کامل: عرض ثابت این بخش نباید روی صفحه‌های سایت بماند. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="rounded-[var(--radius-md)] bg-primary px-6 py-3 text-base font-bold text-white">
        بازگشت به فروشگاه
      </a>
    </div>
  );
}

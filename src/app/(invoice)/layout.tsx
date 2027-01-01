import type { Viewport } from "next";

/**
 * صفحه‌های چاپی (FIX-060) عمداً بیرون از Layout سایت و پنل هستند: قاب موبایل
 * دسکتاپ و منوی پنل نباید روی کاغذ بیایند. عرض ثابت باعث می‌شود گوشی کل برگه
 * A5 را کوچک نشان بدهد، نه این‌که چیدمان آن را به هم بریزد.
 */
export const viewport: Viewport = { width: 620, initialScale: undefined };

export default function InvoiceLayout({ children }: { children: React.ReactNode }) {
  return <main className="min-h-dvh bg-gray-100 print:min-h-0 print:bg-white">{children}</main>;
}

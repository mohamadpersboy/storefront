"use client";

import { useEffect } from "react";
import { ArrowRight, Printer } from "lucide-react";

/** نوار بالای پیش‌نمایش فاکتور؛ روی کاغذ نمی‌آید. */
export function InvoiceToolbar({ backHref, orderNumber }: { backHref: string; orderNumber: number }) {
  // مرورگر نام فایل PDF را از عنوان صفحه در لحظه چاپ برمی‌دارد.
  useEffect(() => {
    const nameFile = () => {
      document.title = `فاکتور ${orderNumber} فرش سقطچی`;
    };
    window.addEventListener("beforeprint", nameFile);
    return () => window.removeEventListener("beforeprint", nameFile);
  }, [orderNumber]);

  return (
    <div className="sticky top-0 z-10 border-b border-black/5 bg-white/85 backdrop-blur-xl print:hidden">
      <div className="mx-auto flex max-w-[600px] items-center justify-between gap-3 px-5 pb-3 pt-[calc(env(safe-area-inset-top)+12px)]">
        {/* بارگذاری کامل: عرض ثابت این بخش نباید روی صفحه‌های سایت بماند. */}
        <a
          href={backHref}
          className="flex h-12 items-center gap-2 rounded-full bg-gray-100 px-5 text-base font-medium text-gray-600 active:bg-gray-200"
        >
          <ArrowRight className="size-5" aria-hidden="true" />
          بازگشت به سفارش
        </a>
        <button
          type="button"
          onClick={() => window.print()}
          className="flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-base font-bold text-white hover:bg-primary-hover"
        >
          <Printer className="size-5" aria-hidden="true" />
          چاپ یا ذخیره PDF
        </button>
      </div>
    </div>
  );
}

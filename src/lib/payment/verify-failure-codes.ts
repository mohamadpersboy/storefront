/**
 * کدهای خطای Verify زرین‌پال که «شکست قطعی» محسوب نمی‌شوند:
 * پرداخت `pending` می‌ماند، برای بررسی دستی علامت می‌خورد، و هیچ استرداد
 * یا اعلان شکستی ارسال نمی‌شود.
 *
 * این ماژول عمداً وابستگی به `env` ندارد تا سرویس‌ها و تست‌ها بتوانند آن را
 * بدون بارگذاری تنظیمات درگاه Import کنند.
 *
 * معنی رسمی (مستند `errorList` زرین‌پال، دسامبر ۲۰۲۶): -50 مبلغ متفاوت، -51 پرداخت
 * ناموفق، -53 مرچنت دیگر، -54 اتوریتی نامعتبر. سه کد -50/-53/-54 یعنی ناهماهنگی
 * داده، نه لغو مشتری؛ پس همیشه بررسی دستی می‌خواهند. -51 فقط با برگشت مشتری از
 * درگاه قطعی است (`isDefinitiveCustomerFailure`)؛ در Cron ممکن است مشتری هنوز
 * در صفحه درگاه باشد.
 */
export const UNCONFIRMED_VERIFY_FAILURE_CODES: ReadonlySet<number> = new Set([-50, -51, -53, -54]);

export function isUnconfirmedVerifyFailureCode(code: number): boolean {
  return UNCONFIRMED_VERIFY_FAILURE_CODES.has(code);
}

/** پرداخت ناموفق/لغوشده؛ فقط وقتی قطعی است که مشتری از درگاه برگشته باشد. */
export const PAYMENT_NOT_COMPLETED_CODE = -51;

export function isDefinitiveCustomerFailure(code: number, customerReturned: boolean | undefined): boolean {
  return customerReturned === true && code === PAYMENT_NOT_COMPLETED_CODE;
}

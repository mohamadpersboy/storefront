# Phase 10 — Retention، زمان‌بندی و هشدار (طراحی؛ پیاده‌سازی نشده)

آخرین بررسی: 2026-12-14 — Commit مرجع: `62b1991`. هیچ Timer، Cron یا Retention خودکار ساخته نشده است.

## Retention (مورد توافق: ۷ روزانه، ۴ هفتگی، ۳ ماهانه)
- Daily: آخرین Backup سالم هر روز UTC. Weekly: اولین Daily سالم هر هفته. Monthly: اولین Daily سالم هر ماه.
- هرگز آخرین Backup سالم حذف نشود. اگر یک مقصد شکست خورد، حذف در آن مقصد انجام نشود.
- Retention DB و تصاویر مستقل‌اند. هر حذف در لاگ ثبت شود.
- **تا قبل از Restore موفق، Retention خودکار فعال نشود.**

## زمان‌بندی (طرح)
- یک Timer روزانه (مثل Timerهای فعلی `storefront-*`)، با `flock`.
- Retry: Exponential Backoff، سقف تلاش مشخص (پیشنهاد: ۵). بعد از سقف: هشدار.
- وضعیت `PARTIAL`: یک مقصد موفق و دیگری ناموفق؛ صف Retry برای مقصد ناموفق.
- آستانه دیسک: توقف اگر کمتر از `MIN_FREE_KB`.
- تشخیص Backup گم‌شده: اگر آخرین Backup سالم قدیمی‌تر از ۲۶ ساعت است، هشدار.

## هشدار
- Hook موجود: `deploy/alert-hook.example.sh` با `monitor.sh` و `cron-failed.sh` مشترک است.
- کانال واقعی (SMS/ایمیل) روی VPS: NOT VERIFIED. فعال‌کردن SMS هزینه دارد و نیاز به تأیید مالک دارد.
- `monitor.sh` وضعیت Backup را بررسی نمی‌کند (VERIFIED از کد). این یک TODO است.

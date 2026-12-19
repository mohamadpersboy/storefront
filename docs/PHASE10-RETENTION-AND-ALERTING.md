# Phase 10 — Retention، زمان‌بندی، Retry و هشدار

آخرین بازبینی: 2026-12-18.

## وضعیت واقعی زمان‌بندی

در بررسی VPS:
- در `systemctl list-timers --all`، Timer مربوط به Backup پیدا نشد.
- جست‌وجوی Cron در مسیرهای بررسی‌شده برای `backup-mongo.sh` و `storefront-backup-staging.service` نتیجه‌ای نداشت.
- Reverse Dependencies سرویس Backup فقط خود سرویس را نشان داد.

نتیجه: زمان‌بندی خودکار از مسیرهای Systemd Timer/Cron بررسی‌شده **NOT VERIFIED / NOT FOUND** است. این نتیجه اجرای دستی یا Trigger خارجی/غیرمستقیم را رد نمی‌کند.

## سیاست Retention

سیاست هدف:
- ۷ نسخه روزانه
- ۴ نسخه هفتگی
- ۳ نسخه ماهانه

تعریف انتخاب:
- Daily: آخرین Backup سالم هر روز UTC.
- Weekly: اولین Daily سالم هفته.
- Monthly: اولین Daily سالم ماه.

قواعد اجباری:
1. فقط Backup با وضعیت کلی `SUCCESS` وارد Retention شود.
2. تا پیش از Restore واقعی موفق و تأیید فعال‌سازی، Retention خودکار خاموش بماند.
3. آخرین Backup سالم در هیچ مقصدی حذف نشود.
4. شکست یا عدم قطعیت هر مقصد، حذف در همان مقصد را متوقف کند.
5. قبل از حذف، فهرست نسخه‌های نگهداری‌شده و checksum مقصدها دوباره بررسی شوند.
6. Retention دیتابیس، تنظیمات و تصاویر مستقل باشد.
7. عملیات حذف باید Dry-run، گزارش ممیزی و قابلیت توقف داشته باشد؛ حذف خودکار بدون تأیید اولیه مالک فعال نشود.

## Retry

- صف Retry باید پایدار باشد و پس از Restart سرویس از بین نرود.
- هر رکورد Retry شامل Backup ID، مقصد، Artifact، تعداد تلاش، زمان تلاش بعدی و آخرین خطای Sanitized باشد.
- Retry فقط برای مقصد ناموفق انجام شود؛ مقصد موفق دوباره Upload نشود مگر Verify آن شکست بخورد.
- Backoff افزایشی با سقف تلاش (پیشنهاد اولیه: ۵) و سقف سن صف.
- عملیات باید Idempotent باشد و از ساخت نسخه‌های تکراری یا overwrite ناخواسته جلوگیری کند.
- وضعیت کلی تا وقتی هر دو مقصد تأیید نشده‌اند SUCCESS نشود.

## هشدارها

موارد لازم:
- شکست Dump، GPG، checksum یا ساخت Manifest
- شکست Upload یا Verify هر مقصد
- باقی‌ماندن PARTIAL بیش از آستانه
- رشد صف Retry یا عبور از حد فضای دیسک
- نبود Backup کامل جدیدتر از آستانه ۲۶ ساعت
- شکست Restore آزمایشی
- ناقص بودن Manifest تصاویر یا عدم تطبیق checksum

Hook نمونه موجود: `deploy/alert-hook.example.sh`. این Hook به‌صورت پیش‌فرض در Journal ثبت می‌کند. ارسال SMS فقط با Secretها و Enable صریح انجام می‌شود و ممکن است هزینه داشته باشد؛ فعال‌سازی یا خرید سرویس جدید نیازمند تأیید مالک است.

## زمان‌بندی هدف

از Systemd Service و Timer مستقل برای هر Environment استفاده شود و با Timerهای موجود تداخل نکند. ساعت مرجع Backup و نام‌گذاری UTC باشد. زمان‌بندی واقعی در فایل Timer تعریف می‌شود؛ سایر تنظیمات رفتاری در EnvironmentFile مرکزی قرار می‌گیرند.

## تنظیمات محیطی

نام و مقدار پیش‌فرض متغیرها در `PHASE10-BACKUP-AUTOMATION-CONFIG.md` تعریف می‌شود. در کد مقدارهای عملیاتی پراکنده یا تکراری hard-code نشوند. Retention باید با `BACKUP_RETENTION_ENABLED=0` پیش‌فرض خاموش باشد تا پس از Restore موفق و تأیید جداگانه فعال شود.

## پیاده‌سازی 10.2 (کد؛ اجرای واقعی NOT VERIFIED)

- `backupctl.sh retention` پیش‌فرض Dry-run است. `--apply` فقط وقتی کار می‌کند که `BACKUP_RETENTION_ENABLED=1` باشد **و** گزارش Restore با PASS کامل (Baseline مقایسه‌شده) با `retention --register-proof` ثبت شده باشد.
- Stop file: وجود `<BACKUP_BASE_DIR>/state/<env>-retention.stop` حذف را قطع می‌کند. هر حذف قبل و بعد در `audit/<env>/retention-*.jsonl` ثبت می‌شود.
- قبل از حذف در یک مقصد، نسخه‌های نگه‌داشته‌شده در همان مقصد از نظر وجود و اندازه اثبات می‌شوند؛ هر تردید فقط همان مقصد را می‌بندد و هشدار می‌دهد.
- Retention تصاویر فقط **Dry-run** (`images_plan`) پیاده شده است؛ `--apply` برای تصاویر عمداً پیاده‌سازی نشده (NOT IMPLEMENTED). Job روزانه هیچ فایلی را از ParsPack یا آرشیو تصاویر حذف نمی‌کند.
- هشدارها: `backup-failed`، `backup-upload-failed`، `backup-partial`، `backup-missing`، `backup-queue`، `backup-disk`، `backup-images`، `backup-config`، `backup-retention` از Hook موجود با Cooldown (`BACKUP_ALERT_COOLDOWN_MINUTES`). فعال‌سازی SMS در خود Hook و با تأیید هزینه است؛ این کد هرگز SMS را فعال نمی‌کند.

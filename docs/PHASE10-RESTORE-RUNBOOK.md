# Phase 10 — Runbook Restore

آخرین بازبینی: 2026-12-18.


> **محدودیت قطعی:** Restore فقط روی MongoDB تازه، جدا و ایزوله انجام می‌شود. Restore روی Production یا Staging زنده ممنوع است. اسکریپت Restore باید این محدودیت را در کد enforce کند، نه اینکه فقط به Runbook تکیه کند.

## وضعیت شواهد

- در 6 دسامبر یک Rehearsal مصنوعی/Seeded اجرا شد: 43 Collection، 82 Index و 1,078 سند.
- گزارش آن Rehearsal نتیجه `IDENTICAL` و تست منفی موفق را ثبت کرده است.
- این Rehearsal، مکانیزم Dump/Restore و Validator را روی داده Synthetic نشان می‌دهد.
- این آزمایش از Backup واقعی Staging/Production رمزگشایی و Restore نکرده است.
- وضعیت Restore واقعی: **NOT VERIFIED**.
- بازیابی کلید خصوصی مستقل و رمزگشایی آرشیو واقعی: **NOT VERIFIED**.

## جریان Restore موردنیاز

1. انتخاب Backup ID و مقصد خارجی؛ فایل‌ها از همان مقصد دریافت شوند.
2. بررسی Manifest، نسخه ابزارها، Environment، Backup ID و وضعیت کلی SUCCESS.
3. بررسی SHA-256 پیش از رمزگشایی؛ هر mismatch موجب توقف کامل شود.
4. بازیابی کلید خصوصی فقط روی ماشین/محیط مجاز و ایزوله؛ کلید خصوصی هرگز به VPS Production منتقل نشود.
5. رمزگشایی به مسیر موقت با Permission محدود و پاک‌سازی کنترل‌شده پس از پایان.
6. ایجاد MongoDB تازه و ایزوله با Replica Set سازگار؛ اسکریپت باید از اتصال به کانتینر/URIهای Production و Staging زنده جلوگیری کند.
7. اجرای `mongorestore --archive --gzip --oplogReplay` روی مقصد ایزوله.
8. مقایسه Databaseها، Collectionها، تعداد اسناد، Indexهای مهم و نمونه اسناد با Manifest/Inventory.
9. بررسی نمونه تصاویر بازیابی‌شده و SHA-256 آن‌ها.
10. اجرای تست‌های Integration/Smoke متناسب با محیط بازیابی.
11. ثبت زمان، حجم، Backup ID، مقصد منبع، نتایج و خطاهای Sanitized.

## الزامات پیاده‌سازی Restore CLI

- فقط Target صریح `isolated` پذیرفته شود.
- نام کانتینر/شبکه/Volume مقصد باید از Allowlist محیط آزمایشی باشد.
- هر URI یا Container شناخته‌شده Production/Staging زنده رد شود.
- `--drop` ممنوع باشد.
- اجرای Restore به‌صورت خودکار در Timer/Job روزانه ممنوع باشد.
- قبل از هر نوشتن، Preflight مقصد ایزوله را اثبات کند؛ در ابهام Fail closed.
- خروجی نهایی PASS فقط پس از اعتبارسنجی داده و Indexها مجاز است؛ Exit Code کانتینر MongoDB به‌تنهایی کافی نیست.

## پیاده‌سازی 10.2 (کد، تست Synthetic؛ اجرای واقعی NOT VERIFIED)

`backupctl.sh restore --backup-id ID --from parspack|gdrive [--baseline F] [--verify-images N] [--report R]` با این رفتار:
- Target فقط `BACKUP_RESTORE_CONTAINER` (نام `restore-*`، بدون واژه staging/production/prod/live، برچسب `com.storefront.restore-target=isolated`، بدون Port منتشرشده، بدون Network/Volume مشترک با Container زنده، **خالی**).
- Artifact از مقصد خارجی دریافت می‌شود؛ SHA-256 پیش از رمزگشایی با `SHA256SUMS` و Manifest مقایسه می‌شود.
- رمزگشایی با Keyring جدا (`BACKUP_RESTORE_GNUPGHOME`، باید با `GNUPGHOME` فرق کند) و **مستقیم در Pipe** به `mongorestore --archive --gzip --oplogReplay` (فایل متن‌ساده روی دیسک نیست؛ `--drop` در کد وجود ندارد).
- اعتبارسنجی: وجود Databaseهای Inventory، `_id_` Index و خواندن نمونه سند در هر Collection؛ با `--baseline` مقایسه دقیق شمارش و نام Indexها. بدون Baseline نتیجه `PASS_STRUCTURAL` است و برای Retention کافی نیست.
- Baseline را با `backupctl.sh stats --container <staging-mongo> --output baseline.json` (فقط‌خواندنی) درست پیش از Backup بساز؛ تفاوت‌های ناشی از نوشتن هم‌زمان باید ارزیابی شوند.

## معیار پذیرش

Restore از Backup دانلودشده از یک مقصد خارجی، با کلید بازیابی مستقل، روی MongoDB ایزوله انجام شود؛ شمارش‌ها، Indexها، نمونه اسناد و تصاویر تطبیق داده شوند و تست‌های لازم پاس شوند. تا آن زمان وضعیت Restore و کل Phase 10 **NOT VERIFIED** است.

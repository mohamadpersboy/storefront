# Phase 10.1 — Local MongoDB Backup (script `backup-mongo.sh` v10.1.5)

آخرین بازبینی: 2026-12-18.

## وضعیت واقعی

**Staging: VERIFIED — مستقر و دو بار با موفقیت محلی اجرا شده است.**

- مسیر فعال در Systemd: `/opt/storefront/backup-tools/backup-mongo.sh`
- نسخه اسکریپت: `10.1.5`
- SHA-256 فایل فعال: `54eb10258efd5b93474487e39cc3cf8871dba1fae42c48368ade5b87a12c`
- دو اجرای واقعی ثبت‌شده:
  - `20261216T213215Z-747a0807`
  - `20261217T165230Z-5de5dd49`
- هر دو اجرا `BACKUP_RESULT=LOCAL_COMPLETE`، `LOCAL_STATUS=SUCCESS` و وضعیت کلی `PENDING` را ثبت کرده‌اند.
- بررسی قبلی checksumها: 12/12 فایل مورد انتظار با فهرست SHA-256 محلی تطبیق داشت.

این شواهد فقط اجرای موفق **بخش محلی Staging** را ثابت می‌کنند. Upload خارجی، صحت محتوای آرشیو با Restore، Backup واقعی Production و بازیابی کلید خصوصی را ثابت نمی‌کنند.

**Production: NOT VERIFIED.** در شواهد بررسی‌شده، اجرای واقعی موفق Production وجود نداشت.

## رفتار پیاده‌سازی‌شده

1. اعتبارسنجی Environment، فایل Secret، نام کانتینر، کلید GPG و فضای آزاد.
2. قفل مستقل هر Environment با `flock`.
3. Inventory دیتابیس‌ها و بررسی اتصال/احراز هویت/Replica Set.
4. Stream مستقیم `mongodump --archive --gzip --oplog` به GPG؛ فایل Dump متن‌ساده روی دیسک نوشته نمی‌شود.
5. بررسی Recipient آرشیو رمزنگاری‌شده.
6. تولید `manifest.json`، `status.json`، `databases.json` و `SHA256SUMS` و انتشار اتمیک پوشه نهایی.
7. کنترل‌های سخت‌گیرانه Lock، Process Group و بازیابی Work Directory نیمه‌کاره.

## آنچه هنوز انجام نمی‌دهد

Upload به ParsPack/Google Drive، تأیید Remote، صف Retry، Remote Retention، زمان‌بندی، هشدار Backup، Restore، Backup تنظیمات و Backup تصاویر.

## پیکربندی فعلی

| متغیر | کاربرد |
|---|---|
| `ENVIRONMENT` | `production` یا `staging` |
| `MONGO_CONTAINER` | کانتینر دیتابیس متناظر با Environment |
| `BACKUP_SECRETS_FILE` | مسیر فایل خصوصی شامل `MONGO_BACKUP_USER` و `MONGO_BACKUP_PASSWORD`؛ فایل Parse می‌شود، Execute نمی‌شود |
| `BACKUP_GPG_FINGERPRINT` | Fingerprint کامل کلید عمومی؛ فقط از EnvironmentFile مورداعتماد |
| `GNUPGHOME` | Keyring دارای کلید عمومی؛ وجود کلید خصوصی موجب توقف می‌شود |
| `BACKUP_BASE_DIR` | مسیر مطلق نسخه‌های محلی |
| `MIN_FREE_KB` | حداقل فضای آزاد، پیش‌فرض 1 GiB |
| `MONGO_HOSTS` / `MONGO_RS` | آدرس اعضای Replica Set و نام Replica Set |

تنظیمات عملیاتی جدید باید طبق سند `PHASE10-BACKUP-AUTOMATION-CONFIG.md` در یک قرارداد پیکربندی مرکزی تعریف شوند. هیچ Secret یا مقدار واقعی نباید در Git یا گزارش‌ها قرار گیرد.

## نکته وضعیت

یک اجرای موفق محلی در `status.json` به‌صورت `status=PENDING`، `local.status=SUCCESS` و `result=LOCAL_COMPLETE` ثبت می‌شود. این رفتار صحیح است؛ چون تا تأیید مستقل هر دو مقصد خارجی، وضعیت کلی نباید SUCCESS شود.

## آزمون‌ها و محدودیت‌ها

- `bash scripts/backup/test-backup-mongo.sh`: تست Synthetic با Docker ساختگی و GPG واقعی در Keyringهای موقت.
- `bash scripts/backup/verify-local-backup.sh <dir>`: بررسی آفلاین Manifest و checksum.
- تست Synthetic، رفتار واقعی MongoDB/Docker و Restore محتوایی را اثبات نمی‌کند.
- یک دیسک فیزیکی: نسخه محلی مستقل از خرابی VPS نیست (R-07).
- کلید خصوصی خارج از VPS: بازیابی آن هنوز NOT VERIFIED (R-09).

**قانون:** `LOCAL_COMPLETE` معادل Backup کامل نیست.

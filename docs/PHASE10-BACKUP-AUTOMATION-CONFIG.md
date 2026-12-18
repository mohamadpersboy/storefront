# Phase 10 — قرارداد خودکارسازی و پیکربندی محیطی

**وضعیت:** سند طراحی برای پیاده‌سازی؛ هیچ تنظیمی روی VPS با این سند تغییر نمی‌کند.
**آخرین بازبینی:** 2026-12-18
**مرجع:** `PHASE10-BACKUP-ARCHITECTURE.md`

## 1. هدف

هدف، حذف تنظیمات پراکنده و اجرای دستی زنجیره Backup است. یک Entry Point عملیاتی واحد باید تمام فرمان‌های روزمره را ارائه کند و تنظیمات رفتاری از EnvironmentFile خوانده شوند.

ساختار پیشنهادی:

```text
scripts/backup/
  backupctl.sh                 # تنها Entry Point عملیاتی
  lib/
    config.sh
    mongo.sh
    encryption-gpg.sh
    manifest.sh
    remote-parspack.sh
    remote-gdrive.sh
    retry.sh
    images.sh
    config-archive.sh
    retention.sh
    verify.sh
    restore.sh
    alert.sh
    process-safety.sh
    scan-workdir.py
  test/
  examples/
    backup.env.example

deploy/systemd/
  storefront-backup@.service
  storefront-backup@.timer
```

این نام‌ها پیشنهادی‌اند؛ پیش از تغییر باید با ساختار واقعی Repo و VPS تطبیق داده شوند. اسکریپت فعلی `backup-mongo.sh` و تست‌های امنیتی آن باید حفظ و در صورت نیاز به‌صورت مرحله‌ای به ماژول تبدیل شوند؛ نه اینکه کنترل‌های اثبات‌شده حذف شوند.

## 2. فرمان‌های Entry Point

`backupctl.sh` باید حداقل فرمان‌های زیر را داشته باشد:

| فرمان | رفتار |
|---|---|
| `preflight` | اعتبارسنجی Environment، ابزارها، مسیرها، مجوزها، فضای آزاد، کلید عمومی و اتصال مقصدها؛ بدون Dump یا Upload واقعی |
| `backup` | تهیه Backup محلی دیتابیس، تنظیمات و تصاویر طبق Enableهای تنظیم‌شده |
| `upload` | ارسال Artifactهای آماده به مقصدهای تعریف‌شده و Verify مستقل هر مقصد |
| `retry` | پردازش فقط رکوردهای Retry؛ بدون تکرار Upload مقصد موفق |
| `verify` | بررسی Manifest، SHA-256، وضعیت مقصدها و کامل‌بودن Artifactها |
| `status` | گزارش وضعیت آخرین Backupها، صف Retry، فضای آزاد و تأخیر |
| `images` | ساخت Manifest، دریافت HTTPS، آرشیو و Verify تصاویر؛ بدون حذف منبع |
| `config` | بسته‌بندی Allowlist تنظیمات و رمزنگاری آن |
| `retention --dry-run` | فقط نمایش مواردی که طبق سیاست واجد شرایط حذف‌اند |
| `retention --apply` | حذف کنترل‌شده؛ فقط با Enable و مجوز جداگانه و پس از Restore موفق |
| `restore` | بازیابی دستی فقط روی Target ایزوله؛ هرگز از Timer فراخوانی نشود |

تست‌ها و ابزارهای توسعه می‌توانند فایل‌های جداگانه داشته باشند؛ منظور از Entry Point واحد، حذف نیاز به اجرای دستی چندین اسکریپت عملیاتی در استفاده روزمره است.

## 3. بخش‌هایی که باید خودکار باشند

### 3.1 خودکارسازی کامل در Job روزانه

- اجرای Preflight و بررسی فضای آزاد.
- قفل مستقل برای هر Environment و جلوگیری از اجرای هم‌زمان.
- Inventory و Dump کامل Replica Set با `mongodump --archive --gzip --oplog`.
- رمزنگاری GPG به‌صورت Stream؛ عدم ایجاد فایل Dump متن‌ساده روی دیسک.
- تولید Manifest، Inventory دیتابیس‌ها، SHA-256 و Status.
- Upload مستقل به ParsPack و Google Drive.
- Verify مقصدها؛ بررسی وجود و اندازه و Hash. اگر Remote Hash قابل‌اتکا ارائه نکند، فایل برای محاسبه SHA-256 دوباره Download شود.
- ثبت وضعیت مستقل هر مقصد و وضعیت کلی PENDING/PARTIAL/SUCCESS/FAILED.
- ایجاد صف Retry پایدار و تلاش مجدد فقط برای مقصد ناموفق.
- ثبت Log ساختاریافته و Sanitized و ارسال Alert از Hook موجود.
- پاک‌سازی فایل‌های موقت فقط پس از اثبات پایان فرایندهای فرزند؛ کنترل‌های فعلی Process Safety حفظ شوند.

### 3.2 خودکارسازی با Enable خاموش تا زمان تأیید

- Backup تنظیمات عملیاتی از مسیرهای Allowlist.
- Backup تصاویر از Manifest مرجع، دریافت HTTPS و آرشیو Append-only.
- Retention دیتابیس و تصاویر.
- پاک‌سازی Artifactهای موقت قدیمی.
- بررسی هشدار Backup گم‌شده و صف Retry عقب‌افتاده.

این قابلیت‌ها در کد پیاده‌سازی شوند، اما Enableهای مخرب/حذف‌محور به‌صورت پیش‌فرض خاموش بمانند.

### 3.3 عملیات دستی و دارای تأیید مستقل

- واردکردن اولیه Credentialهای ParsPack و Google Drive.
- تأیید Fingerprint کلید عمومی و واردکردن فقط کلید عمومی به Keyring VPS.
- بازیابی/نگهداری کلید خصوصی و Passphrase خارج از VPS.
- فعال‌سازی SMS یا سرویس پولی.
- فعال‌سازی Retention پس از Restore واقعی موفق.
- اجرای Restore؛ فقط با فرمان دستی و Target ایزوله.
- هرگونه حذف از منبع تصاویر، Restore روی داده زنده، تغییر دسترسی‌ها یا تغییر سرویس‌های Production.

## 4. قرارداد EnvironmentFile

تنظیمات غیرمحرمانه باید از یک فایل مرکزی مورداعتماد خوانده شوند؛ برای مثال:

- فایل مشترک: `/etc/storefront/backup.env`
- تنظیمات مخصوص محیط: `/etc/storefront/backup-production.env` و `/etc/storefront/backup-staging.env`
- این مسیرها نمونه‌اند و تا زمان تأیید، روی VPS ایجاد نشده‌اند.

Systemd Service باید EnvironmentFileها را بارگذاری کند. اسکریپت‌ها نباید برای یک مقدار واحد از چند منبع با اولویت مبهم استفاده کنند. مقدار اجباریِ تعریف‌نشده یا نامعتبر باید موجب توقف Fail-closed شود.

### 4.1 متغیرهای عمومی

| متغیر | کاربرد | قاعده |
|---|---|---|
| `BACKUP_BASE_DIR` | مسیر Backup محلی | مسیر مطلق و محدود به کاربر سرویس |
| `MIN_FREE_KB` | حداقل فضای آزاد | عدد مثبت؛ پیش‌فرض محافظه‌کارانه |
| `BACKUP_WARN_FREE_KB` | آستانه هشدار فضای آزاد | از حد توقف کمتر نباشد |
| `BACKUP_MAX_TEMP_BYTES` | سقف فضای فایل‌های موقت/صف | پیش از شروع Job بررسی شود |
| `BACKUP_ENVIRONMENT` یا `ENVIRONMENT` | محیط هدف | فقط production یا staging |
| `BACKUP_LOG_LEVEL` | سطح جزئیات Log | هرگز Secret چاپ نشود |
| `BACKUP_ALERT_HOOK` | مسیر Hook هشدار | مسیر ثابت و مورداعتماد |

### 4.2 متغیرهای MongoDB و GPG

| متغیر | کاربرد | قاعده |
|---|---|---|
| `MONGO_CONTAINER` | نام کانتینر Mongo متناظر با محیط | Allowlist و Guard متقابل Production/Staging |
| `MONGO_HOSTS` | اعضای Replica Set | اعتبارسنجی Host/Port |
| `MONGO_RS` | نام Replica Set | اعتبارسنجی قالب |
| `BACKUP_GPG_FINGERPRINT` | Trust Anchor کلید عمومی | Fingerprint کامل؛ فقط EnvironmentFile مورداعتماد |
| `GNUPGHOME` | مسیر Keyring عمومی | خصوصی، بدون کلید خصوصی و با Permission محدود |
| `BACKUP_SECRETS_FILE` یا مسیر Credential | مسیر Credential دیتابیس | تا مهاجرت امن از روش فعلی، سازگاری حفظ شود |

نام متغیرهای موجود در `backup-mongo.sh` باید در Refactor بی‌دلیل تغییر نکند. تغییر نام، مهاجرت تنظیمات و سازگاری VPS باید مستند و تست شود.

### 4.3 متغیرهای مقصدهای خارجی

| متغیر | کاربرد |
|---|---|
| `RCLONE_CONFIG` | مسیر فایل پیکربندی/credential مربوط به rclone |
| `PARSPACK_REMOTE` | نام Remote تعریف‌شده برای ParsPack |
| `PARSPACK_BUCKET` | Bucket خصوصی |
| `PARSPACK_PREFIX` | Prefix مسیر Artifactها |
| `GDRIVE_REMOTE` | نام Remote گوگل درایو |
| `GDRIVE_ROOT_FOLDER_ID` | شناسه پوشه مقصد |
| `BACKUP_REMOTE_VERIFY_MODE` | روش Verify؛ باید قابلیت واقعی هر Remote را پشتیبانی کند |
| `BACKUP_UPLOAD_TIMEOUT_SECONDS` | Timeout انتقال |
| `BACKUP_UPLOAD_CONCURRENCY` | سقف انتقال هم‌زمان |

نام Remote و مسیرها تنظیمات‌اند؛ Access Key، Secret Key، OAuth Token و Refresh Token محرمانه‌اند و نباید در فایل نمونه یا Git قرار گیرند.

### 4.4 متغیرهای Retry و هشدار

| متغیر | کاربرد |
|---|---|
| `BACKUP_RETRY_MAX_ATTEMPTS` | سقف تلاش مجدد |
| `BACKUP_RETRY_BASE_SECONDS` | تأخیر پایه Backoff |
| `BACKUP_RETRY_MAX_SECONDS` | سقف تأخیر |
| `BACKUP_RETRY_MAX_AGE_HOURS` | حداکثر عمر رکورد Retry |
| `BACKUP_ALERT_PARTIAL_MINUTES` | آستانه هشدار PARTIAL |
| `BACKUP_ALERT_MISSING_HOURS` | آستانه نبود Backup کامل |
| `BACKUP_ALERT_DISK_PERCENT` | آستانه هشدار مصرف دیسک |

### 4.5 متغیرهای Retention و Images

| متغیر | کاربرد | مقدار آغازین پیشنهادی |
|---|---|---|
| `BACKUP_RETENTION_ENABLED` | فعال‌سازی حذف Retention | `0` |
| `BACKUP_RETENTION_DAILY` | تعداد روزانه | `7` |
| `BACKUP_RETENTION_WEEKLY` | تعداد هفتگی | `4` |
| `BACKUP_RETENTION_MONTHLY` | تعداد ماهانه | `3` |
| `BACKUP_IMAGES_ENABLED` | فعال‌سازی آرشیو تصاویر | `0` تا پایان تست |
| `IMAGE_SOURCE_BASE_URL` | Base URL HTTPS تصاویر | بدون Credential در URL |
| `IMAGE_ARCHIVE_REMOTE` | مقصد آرشیو تصاویر | Remote تعریف‌شده |
| `IMAGE_ARCHIVE_ROOT` | مسیر ریشه آرشیو | مسیر تاریخ‌دار و Append-only |
| `IMAGE_MAX_CONCURRENCY` | تعداد دانلود هم‌زمان | محدود و قابل تنظیم |
| `IMAGE_MAX_BYTES` | سقف اندازه هر فایل | مثبت و اعتبارسنجی‌شده |

### 4.6 Backup تنظیمات

`BACKUP_CONFIG_ENABLED` برای فعال‌سازی بسته تنظیمات استفاده شود. فهرست فایل‌ها در کد به‌صورت Allowlist بازبینی‌شده باشد؛ متغیر محیطی نباید بتواند مسیر دلخواهی مثل کل Root Filesystem را وارد آرشیو کند.

فایل‌های Secret باید فقط در نسخه رمزنگاری‌شده قرار گیرند. فایل‌های متنی حساس نباید در Work Directory، Log یا Artifact بدون رمزنگاری باقی بمانند.

## 5. مرز Secretها

EnvironmentFile عمومی فقط تنظیمات غیرمحرمانه را نگه دارد. برای Secretها، ترجیح با Systemd Credentials یا فایل‌های Credential محدودشده است که فقط در زمان اجرای سرویس در دسترس باشند.

Secretهای موردنیاز شامل:
- MongoDB backup username/password
- ParsPack S3 access key/secret
- Google Drive OAuth/refresh token
- کلید API و اطلاعات گیرندگان کانال SMS، فقط در صورت تأیید فعال‌سازی

اگر به‌دلیل محدودیت ابزار مجبور به استفاده از EnvironmentFile محرمانه شدیم، مالکیت root، Permission حداقلی، عدم دسترسی نوشتن کاربر سرویس و عدم چاپ Environment در Log باید بررسی شود.

هیچ اسکریپت Setup نباید Secret تولیدشده یا واردشده را در Git، stdout، گزارش Phase یا Command Line ثبت کند. Setup می‌تواند فایل‌های لازم را از ورودی تعاملی/Secret Manager بسازد، اما دریافت و Provision اولیه Credentialها را نمی‌توان بدون ارائه امن آن‌ها حذف کرد.

## 6. زمان‌بندی

Systemd Service و Timer روزانه برای هر Environment جدا باشد. Timerهای فعلی نباید جایگزین یا تغییر داده شوند.

زمان اجرای Timer یک ویژگی Systemd Unit است، نه متغیر عادی Shell؛ بنابراین در فایل Timer نسخه‌بندی‌شده مدیریت می‌شود. تمام تنظیمات رفتاری Job در EnvironmentFile قرار می‌گیرند. زمان ثبت Manifest و مسیرها UTC باشد.

## 7. Fail-safeهای غیرقابل‌چشم‌پوشی

- Production و Staging هرگز با نام کانتینر یا متغیر اشتباه هدف‌گیری نشوند.
- هر مقصد خارجی مستقل Verify شود.
- شکست یک مقصد نباید موفقیت مقصد دیگر را از بین ببرد.
- Retention تا Restore موفق و مجوز صریح خاموش بماند.
- هیچ Retention روی Backup با وضعیت PENDING/PARTIAL/FAILED اجرا نشود.
- آخرین Backup سالم هرگز حذف نشود.
- Images Job هیچ‌وقت منبع اصلی را حذف نکند.
- Restore فقط روی Target ایزوله و تازه مجاز باشد.
- Secretها در Log، argv، Manifest یا Git ظاهر نشوند.
- در هر ابهام در مورد Process، Lock، Target یا مالکیت فایل، Fail closed.
- Backup محلی روی یک دیسک به‌عنوان نسخه مستقل گزارش نشود.

## 8. پذیرش پیاده‌سازی

- یک فایل نمونه Environment کامل و مستند وجود داشته باشد.
- برای هر متغیر: نوع، Required/Optional، Default، Validation و اثر امنیتی مستند شود.
- هیچ مقدار عملیاتی تکراری در چند اسکریپت hard-code نباشد.
- Preflight خطاهای پیکربندی را قبل از دسترسی به دیتابیس یا Remote گزارش کند.
- تست‌های واحد و Fault Injection برای هر ماژول وجود داشته باشد.
- تست‌های فعلی 10.1.5 بدون کاهش پوشش و کنترل امنیتی پاس شوند.
- تست Upload/Verify/Retry هر مقصد مستقل و Idempotent باشد.
- تست Retention فقط در Dry-run و Fixtureهای آزمایشی انجام شود تا مجوز فعال‌سازی واقعی صادر شود.
- Restore واقعی فقط در مرحله مجاز و روی MongoDB ایزوله اجرا شود.

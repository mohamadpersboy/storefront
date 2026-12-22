# Phase 10 — معماری Backup (وضعیت واقعی و مسیر تکمیل)

آخرین بازبینی: 2026-12-18 — شاخه `docker-migration`.

چهار مفهوم جدا هستند: **کد وجود دارد / تست شده / روی VPS مستقر شده / در محیط واقعی اجرا و تأیید شده است.** وجود کد یا موفقیت اجرای محلی، به‌تنهایی اثبات بازیابی‌پذیری نیست.

## وضعیت مبتنی بر شواهد

| قابلیت | وضعیت | شواهد / محدودیت |
|---|---|---|
| اسکریپت محلی MongoDB نسخه 10.1.5 برای Staging | **VERIFIED** | مسیر فعال Systemd برابر `/opt/storefront/backup-tools/backup-mongo.sh` است؛ دو اجرای واقعی در 16 و 17 دسامبر با `LOCAL_COMPLETE` و `LOCAL_STATUS=SUCCESS` ثبت شده‌اند. |
| تهیه آرشیو رمزنگاری‌شده محلی Staging | **VERIFIED** | هر دو اجرای ثبت‌شده خروجی محلی موفق داشته‌اند؛ Manifest وضعیت رمزنگاری‌شده را ثبت کرده است. |
| کنترل SHA-256 نسخه‌های محلی | **VERIFIED** | در بررسی قبلی 12/12 فایل مورد انتظار با `SHA256SUMS` تطبیق داشتند. این فقط یکپارچگی فایل نسبت به checksum محلی را اثبات می‌کند، نه صحت محتوای Mongo یا قابلیت Restore. |
| Backup واقعی Production | **NOT VERIFIED** | شواهد اجرای موفق Production در بررسی موجود نبود. |
| تست محلی اسکریپت و کنترل‌های امنیتی | **VERIFIED (Synthetic)** | تست‌ها از Docker ساختگی و Keyringهای موقت استفاده می‌کنند؛ رفتار واقعی Mongo/Docker را به‌تنهایی اثبات نمی‌کنند. |
| Rehearsal ساختگی Dump/Restore | **VERIFIED (Synthetic)** | در 6 دسامبر، 43 Collection، تعداد 1,078 سند و 82 Index در محیط آزمایشی مقایسه شدند؛ نتیجه گزارش‌شده IDENTICAL بود. این Restore از Backup واقعی Staging/Production نیست. |
| Restore از Backup واقعی | **NOT VERIFIED** | هیچ شاهدی از رمزگشایی و Restore یک آرشیو واقعی Staging/Production روی MongoDB ایزوله ثبت نشده است. |
| Upload دیتابیس به ParsPack Cloud Storage و Google Drive | **NOT IMPLEMENTED** | کد Upload و تأیید مستقل مقصدها در Repository وجود ندارد. |
| تأیید checksum پس از Upload | **NOT IMPLEMENTED** | باید برای هر مقصد مستقل پیاده‌سازی شود؛ در صورت نبود SHA-256 سمت سرویس، دانلود مجدد و محاسبه محلی لازم است. |
| صف Retry پایدار و وضعیت PARTIAL | **NOT IMPLEMENTED** | طراحی در سند Retention/Alerting ثبت شده؛ پیاده‌سازی نشده است. |
| زمان‌بندی خودکار Backup | **NOT VERIFIED / NOT FOUND** | در بررسی Systemd Timerها، Cronهای مسیرهای بررسی‌شده و Reverse Dependencies، زمان‌بندی Backup پیدا نشد. Trigger خارجی یا اجرای دستی همچنان ممکن است. |
| Retention خودکار | **NOT IMPLEMENTED** | تا Restore واقعی موفق و تأیید جداگانه نباید فعال شود. |
| Backup تنظیمات و Secretها | **NOT IMPLEMENTED** | باید فقط مسیرهای Allowlistشده و به‌صورت رمزنگاری‌شده بسته‌بندی شوند. |
| Backup تصاویر | **R-06 PARTIAL** | Staging: Backup و Restore از هر دو مقصد VERIFIED (2026-12-23)؛ Production باقی است. |
| هشدار عملیاتی Backup | **NOT VERIFIED** | Hook نمونه موجود است؛ اتصال واقعی کانال و هشدارهای Backup اثبات نشده‌اند. |
| بازیابی کلید خصوصی | **NOT VERIFIED** | کلید خصوصی باید خارج از VPS بماند؛ تمرین بازیابی و رمزگشایی Backup واقعی هنوز اثبات نشده است. |

## وضعیت پیاده‌سازی 10.2 (Repository) — جدا از وضعیت VPS

ستون‌ها: **کد** = در Repository هست؛ **تست** = تست Synthetic (Docker/curl ساختگی، GPG موقت، rclone واقعی با Backend محلی)؛ **VPS/واقعی** = هیچ‌چیز از این بخش روی VPS اجرا نشده است.

| قابلیت | کد | تست محلی | VPS / سرویس واقعی |
|---|---|---|---|
| `backupctl.sh` + فرمان‌ها | بله | VERIFIED (Synthetic) | NOT VERIFIED |
| Upload مستقل ParsPack S3 / Google Drive، Verify مستقل، `--immutable` | بله | VERIFIED با rclone واقعی روی Backend محلی (نه S3/Drive واقعی) | NOT VERIFIED |
| وضعیت PENDING/PARTIAL/SUCCESS/FAILED + صف Retry پایدار با Backoff | بله | VERIFIED (Synthetic) | NOT VERIFIED |
| رعایت سقف ۳۰۰ درخواست/دقیقه ParsPack (`--tpslimit`، پیش‌فرض ۱۲۰/دقیقه) | بله | فقط اعتبارسنجی مقدار؛ رفتار واقعی سقف اندازه‌گیری نشده | NOT VERIFIED |
| Backup تنظیمات (Allowlist، رمزنگاری در حافظه) | بله | VERIFIED (Synthetic) | NOT VERIFIED (دسترسی خواندن فایل‌های root برای کاربر سرویس تأیید نشده) |
| Backup تصاویر → ParsPack Cloud + Google Drive (Append-only، Tombstone، Retry، Restore کامل) | بله | VERIFIED (Synthetic؛ curl و Mongo ساختگی) | NOT VERIFIED؛ فایل یتیم: scripts/ops/media-orphans.mjs |
| Retention 7/4/3 (Dry-run، Guardها، Audit، Stop file) | بله (دیتابیس)؛ تصاویر فقط Dry-run | VERIFIED (Synthetic) | NOT VERIFIED؛ پیش‌فرض خاموش |
| Restore ایزوله + Guard + SHA قبل از رمزگشایی | بله | VERIFIED (Synthetic؛ mongorestore ساختگی) | NOT VERIFIED (Restore واقعی انجام نشده) |
| Unitهای Systemd (۸ فایل) | بله | بررسی ایستا و `systemd-analyze calendar` | نصب نشده، فعال نشده |
| هشدار از طریق Hook موجود | بله | VERIFIED با Hook ساختگی | SMS: NOT VERIFIED و غیرفعال |
| بازیابی کلید خصوصی و Backup واقعی Production | — | — | NOT VERIFIED |

## قرارداد وضعیت

- `LOCAL_COMPLETE`: Dump و رمزنگاری محلی و فایل‌های متادیتا کامل شده‌اند؛ **به معنی Backup کامل نیست**.
- `PENDING`: حداقل یک مقصد موردنیاز هنوز تأیید نشده است.
- `PARTIAL`: یکی از مقصدها تأیید شده و دیگری ناموفق/در انتظار Retry است.
- `SUCCESS`: فقط وقتی مجاز است که همه اجزای لازم و هر دو مقصد دیتابیس با روش معتبر تأیید شده باشند.
- `FAILED`: مرحله محلی یا جریان ضروری شکست خورده است.

## معماری هدف

یک Entry Point عملیاتی واحد با فرمان‌های `backup`، `upload`، `retry`، `verify`، `images`، `config`، `retention`، `restore` و `status` ایجاد شود. این فرمان‌ها می‌توانند از ماژول‌های داخلی استفاده کنند؛ لازم نیست منطق در یک فایل بزرگ و غیرقابل نگهداری ادغام شود.

1. **Database:** برای Production و Staging اجرای مستقل `mongodump --archive --gzip --oplog`؛ بدون `--db` یا `--collection` در Dump کامل Replica Set.
2. **Encryption:** حفظ GPG/OpenPGP فعلی؛ VPS فقط کلید عمومی داشته باشد. Fingerprint کامل از EnvironmentFile مورداعتماد خوانده شود. کلید خصوصی و Passphrase هرگز به VPS یا Git منتقل نشوند.
3. **Local staging:** نسخه محلی فقط صف/کپی موقت است و جای دو مقصد خارجی را نمی‌گیرد.
4. **Remote:** ارسال مستقل به ParsPack S3-compatible و Google Drive؛ ثبت نتیجه و Verify مستقل هر مقصد.
5. **Retry:** صف پایدار و Idempotent؛ Retry فقط برای مقصد شکست‌خورده، با Backoff و سقف تلاش.
6. **Images:** Manifest مرجع، دریافت HTTPS، checksum، آرشیو Append-only و ثبت حذف‌ها؛ از `rclone sync` بدون طراحی صریح حذف استفاده نشود.
7. **Config:** بسته Allowlistشده از فایل‌های عملیاتی؛ فایل‌های دارای Secret فقط رمزنگاری‌شده.
8. **Retention:** فقط نسخه‌های SUCCESS و فقط بعد از Restore موفق و مجوز فعال‌سازی؛ آخرین نسخه سالم هرگز حذف نشود.
9. **Scheduling:** Systemd service/timer روزانه؛ بدون دست‌کاری Timerهای موجود و با واحدهای مستقل برای Production و Staging.
10. **Restore:** فرمان دستی و صریح، فقط روی MongoDB تازه و ایزوله؛ Restore خودکار یا روی Production ممنوع.
11. **Alerting:** استفاده از Hook موجود پس از بررسی؛ SMS یا سرویس پولی بدون تأیید هزینه فعال نشود.

## اسناد مرتبط

- `PHASE10-BACKUP-LOCAL.md`
- `PHASE10-BACKUP-AUTOMATION-CONFIG.md`
- `PHASE10-ENCRYPTION-GPG.md`
- `PHASE10-IMAGES-BACKUP.md`
- `PHASE10-RETENTION-AND-ALERTING.md`
- `PHASE10-RESTORE-RUNBOOK.md`

## دروازه نهایی

Phase 10 تا زمان Backup واقعی Production و Staging، تأیید دو مقصد، بازیابی کلید، Restore از مقصد خارجی روی MongoDB ایزوله، تطبیق داده و تصاویر، و تست Retry/Alert/Retention همچنان **NOT VERIFIED** باقی می‌ماند.

# موارد باز زیرساخت

آخرین بازبینی: 2026-12-18 — شاخه `docker-migration`.

وضعیت‌ها: OPEN، MITIGATED، ACCEPTED، RESOLVED، VERIFIED، NOT VERIFIED.

## Phase 10 — وضعیت واقعی

| ID | موضوع | وضعیت | شاهد / اقدام بعدی |
|---|---|---|---|
| R-06 | Backup مستقل تصاویر | PARTIAL | Staging: Backup به دو مقصد و Restore کامل موفق (2026-12-23). Production و Timer باقی است. |
| R-07 | نبود دیسک مستقل | OPEN | VPS یک دیسک فیزیکی دارد؛ دو مقصد خارجی برای کاهش ریسک لازم‌اند. |
| R-08 | چرخه کامل Backup/Restore | OPEN | Staging local backup اجرا شده؛ Restore واقعی از مقصد خارجی هنوز انجام نشده است. |
| R-09 | بازیابی کلید رمزنگاری | OPEN | دو نسل کلید وجود دارد؛ بازیابی مستقل و رمزگشایی آرشیوهای واقعی هنوز اثبات نشده است. |
| R-10 | وابستگی Google Drive به اینترنت بین‌الملل | OPEN | Retry/Alert لازم است؛ جایگزین مستقل بررسی نشده است. |
| R-11 | مصرف دیسک فایل‌های موقت | MITIGATED (جزئی) | Stream مستقیم به GPG، قفل، کنترل فضای آزاد و مدیریت Work Dir در نسخه 10.1.5 وجود دارد؛ Upload/Retry و اجرای طولانی‌مدت هنوز بررسی نشده‌اند. |
| R-12 | حفاظت Secretها | MITIGATED (جزئی) | اسکریپت محلی فایل Secret را Parse می‌کند و مقدار رمز را در argv/log قرار نمی‌دهد؛ مسیر Remote credentials هنوز پیاده‌سازی نشده است. |

## شواهد تازه Phase 10.1

- اسکریپت فعال Systemd در VPS: `/opt/storefront/backup-tools/backup-mongo.sh`.
- نسخه فعال: `10.1.5`.
- دو اجرای واقعی Staging در 16 و 17 دسامبر با `LOCAL_COMPLETE` و `LOCAL_STATUS=SUCCESS` ثبت شده‌اند.
- این شواهد Backup محلی Staging را تأیید می‌کنند؛ Production، Remote Upload و Restore واقعی را تأیید نمی‌کنند.
- بررسی Systemd Timerها، Cronهای مسیرهای بررسی‌شده و Reverse Dependencies، زمان‌بندی خودکار Backup را پیدا نکرد؛ Trigger خارجی/دستی رد نشده است.
- Rehearsal مصنوعی 6 دسامبر با 43 Collection و 1,078 سند موفق گزارش شده؛ این Restore واقعی از Backup عملیاتی نیست.

## TODO

1. پیاده‌سازی Orchestrator واحد Backup با ماژول‌های داخلی برای DB، Config، Images، Upload، Verify، Retry، Retention، Restore و Status.
2. تعریف یک قرارداد EnvironmentFile مرکزی برای تنظیمات غیرمحرمانه و استفاده از Systemd Credentials/فایل‌های محدودشده برای Secretها.
3. پیاده‌سازی ParsPack S3-compatible و Google Drive با Verify مستقل مقصدها.
4. Backup تنظیمات فقط از Allowlist؛ فایل‌های حاوی Secret فقط رمزنگاری‌شده.
5. Backup تصاویر با Manifest، SHA-256 و آرشیو Append-only.
6. Systemd Service/Timer مجزا برای Staging و Production، بدون تداخل با Timerهای موجود.
7. Retry و Alert با استفاده از Hook موجود؛ SMS پولی فقط با تأیید.
8. Retention فقط پس از Restore واقعی موفق و تأیید جداگانه فعال شود.
9. Restore از مقصد خارجی روی MongoDB ایزوله و بازیابی مستقل کلیدها.
10. Risk Register پروژه پس از هر شواهد اجرایی بازبینی شود.

## محدودیت‌های ثابت

- هیچ Secret، Token، Password، Private Key یا Connection String در Git/Log/Report قرار نگیرد.
- کد GitHub به‌تنهایی اثبات Deploy روی VPS نیست.
- هیچ Backup، Restore، Migration، Restart، حذف یا تغییر VPS بدون مجوز صریح همان محدوده اجرا نشود.
- وضعیت Restore صرفاً از Exit Code کانتینر MongoDB نتیجه‌گیری نشود.

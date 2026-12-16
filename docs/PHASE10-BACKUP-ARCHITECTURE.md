# Phase 10 — معماری Backup (وضعیت واقعی)

آخرین بررسی: 2026-12-16 — به‌روزرسانی Phase 10.1.5 (اسکریپت v10.1.5). جزئیات: `PHASE10-BACKUP-LOCAL.md`.
چهار مفهوم جدا هستند: **کد وجود دارد / اجرا شده / تست شده / مستقر شده.**

| قابلیت | کد | تست | روی VPS اجرا شده | یادداشت |
|---|---|---|---|---|
| `mongodump --archive --gzip --oplog` | ✅ | Synthetic (Docker جعلی) | NOT VERIFIED | URI در ریشه Deployment؛ `--db` ممنوع با `--oplog` |
| رمزنگاری GPG (stream، بدون فایل متن‌ساده) | ✅ | کلید موقت | NOT VERIFIED | |
| Manifest + `SHA256SUMS` + `databases.json` | ✅ | ✅ | NOT VERIFIED | |
| `flock` به‌ازای هر Environment | ✅ | ✅ | NOT VERIFIED | |
| بررسی فضای آزاد (پیش‌فرض ۱ GiB) | ✅ | ✅ | NOT VERIFIED | |
| Process Group با تأیید رهبر گروه، وضعیت سه‌حالته ALIVE/DEAD/UNKNOWN (فقط DEAD اجازه پاک‌سازی)، Exit 4، SIGINT/SIGTERM/SIGHUP | ✅ | ✅ (واقعی + شبیه‌سازی `ps`) | NOT VERIFIED | |
| بازیابی Work Dir مانده (Lock + اسکن `/proc` بدون قاعده سنی؛ UNUSED/IN_USE/INCONCLUSIVE؛ در شک Exit 3 و حفظ بایت‌به‌بایت) | ✅ | ✅ (واقعی: فرزند زنده، فایل حذف‌شده، non-dumpable) | NOT VERIFIED | |
| اجرای فقط با کاربر سرویس غیر-Root؛ Base Dir ‎0700 | ✅ | ✅ | NOT VERIFIED | سازگاری: Root رد می‌شود |
| ردّ کلید خصوصی روی میزبان (Fail-closed، بدون Bypass) | ✅ | ✅ | NOT VERIFIED | |
| Trust Anchor: Fingerprint کامل از `BACKUP_GPG_FINGERPRINT` (EnvironmentFile مورداعتماد) + بررسی کلید (Expired/Revoked/Disabled/زیرکلید) + بررسی بسته‌های رمزنگاری | ✅ | ✅ (GnuPG واقعی در Keyring موقت) | NOT VERIFIED | کلید جدید روی VPS نصب نشده |
| `status.json` محلی (`local.status`, `result`) | ✅ | ✅ | NOT VERIFIED | |
| Atomic move (`.partial` ← نهایی) | ✅ | ✅ | NOT VERIFIED | |
| `verify-local-backup.sh` | ✅ | — | NOT VERIFIED | |
| Upload به ParsPack S3 / Google Drive | ❌ | — | — | فقط تست فایل آزمایشی |
| Verification پس از Upload | ❌ | — | — | |
| Retry Queue / PARTIAL / Remote Retention | ❌ | — | — | طرح: `PHASE10-RETENTION-AND-ALERTING.md` |
| Timer / Cron Backup | ❌ | — | — | هیچ Timer نیست |
| Restore | ❌ (فقط Runbook) | — | — | `PHASE10-RESTORE-RUNBOOK.md` |
| Backup تنظیمات (`.env.production`، Compose، Nginx، timerها) | ❌ | — | — | |
| Backup تصاویر | ❌ | — | — | `PHASE10-IMAGES-BACKUP.md` |

## کدهای خروج و وضعیت
- Exit 2: `ENVIRONMENT` نامعتبر. Exit 1: هر خطای دیگر (`fail`).
- `status.json` (Schema 2، Phase 10.1.2): `status` کلی `PENDING` یا `FAILED`؛ `local.status` = `SUCCESS`/`FAILED`؛ `result` = `LOCAL_COMPLETE`/`LOCAL_FAILED`؛ مقصدها `PENDING`. دیگر با stdout تناقض ندارد. `SUCCESS` کلی فقط بعد از تأیید دو مقصد.
- پوشه نهایی: `<BASE>/<env>/<yyyy>/<mm>/<dd>/<backup-id>/`؛ شکست: `failed/<env>/<id>/`.

## آنچه پوشش داده نمی‌شود
Upload، Retry، Retention، Timer، هشدار شکست، Restore، Config، تصاویر، دیسک مستقل (R-07).
قانون: `LOCAL_COMPLETE` ≠ Backup کامل. معیار کامل: دو مقصد خارجی + Restore آزمایشی موفق.

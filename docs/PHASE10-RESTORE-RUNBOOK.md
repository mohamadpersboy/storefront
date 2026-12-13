# Phase 10 — Runbook Restore (طراحی؛ اجرا نشده)

آخرین بررسی: 2026-12-14 — Commit مرجع: `62b1991`. وضعیت: **NOT VERIFIED — Restore هیچ‌وقت اجرا نشده است.**

> ⚠️ Restore فقط روی MongoDB **جدا و ایزوله** (نه Production، نه Staging زنده). این Runbook را روی Production اجرا نکن.

## مراحل
1. دریافت `mongo.archive.gz.gpg`، `manifest.json`، `SHA256SUMS` از مقصد خارجی.
2. `sha256sum -c SHA256SUMS`. اگر شکست: توقف.
3. بازیابی کلید خصوصی GPG **فقط** روی ماشین مجاز خارج از VPS.
4. `gpg --decrypt mongo.archive.gz.gpg > mongo.archive.gz` (روی ماشین ایزوله؛ فایل متن‌ساده بعد از تست پاک شود).
5. Mongo تازه و ایزوله (Replica Set تک‌نود، پورت داخلی).
6. `mongorestore --archive=mongo.archive.gz --gzip --oplogReplay`.
7. مقایسه: تعداد Databaseها با `databases.json`؛ فهرست Collectionها؛ شمارش اسناد؛ Indexها (شامل Unique جزئی `WalletTransaction.idempotencyKey`)؛ نمونه اسناد.
8. بررسی نمونه تصاویر (HTTPS، SHA-256 از Manifest تصاویر).
9. ثبت زمان کل Restore و نتیجه (PASS/FAIL).

## بازیابی کلید GPG
- نسخه مستقل کلید خصوصی نزد مالک. روش و محل در این سند ثبت نمی‌شود.
- تمرین: وارد کردن کلید روی ماشین تمیز + رمزگشایی یک Backup آزمایشی. **NOT VERIFIED.**

## معیار قبول
همه شمارش‌ها برابر، Indexها برابر، برنامه روی DB بازیابی‌شده تست Integration را می‌گذراند.

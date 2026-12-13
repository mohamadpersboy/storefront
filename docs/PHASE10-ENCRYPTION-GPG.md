# Phase 10 — رمزنگاری Backup با GPG

آخرین بررسی: 2026-12-14 — Commit مرجع: `62b1991`.

## تصمیم نهایی
- روش رمزنگاری: **GPG (OpenPGP)**. `age` **منسوخ** است و هیچ کدی از آن استفاده نمی‌کند (بررسی `grep` روی Repo).
- VPS فقط کلید عمومی دارد. کلید خصوصی و Passphrase خارج از VPS و خارج از Git هستند.
- Fingerprint کلید (عمومی، غیرمحرمانه): `43F38F65C7022C9AA187DCFCCFF200A452586EB0`.
- اسکریپت باید با **Fingerprint کامل** صدا زده شود، نه با UID.

## شواهد
| ادعا | وضعیت |
|---|---|
| کلید عمومی روی VPS وارد شد | NOT VERIFIED در این مرحله (ادعای مالک) |
| کلید خصوصی روی VPS نیست | NOT VERIFIED (اسکریپت reconcile شمارش `sec` را می‌دهد) |
| Fingerprint لپ‌تاپ = VPS | ادعای مالک؛ NOT VERIFIED در این مرحله |
| رمزنگاری/رمزگشایی مصنوعی با Kleopatra | ادعای مالک |
| تست CI با کلید موقت | VERIFIED در کد (`test-backup-mongo.sh`) |
| بازیابی کلید از نسخه مستقل | **NOT VERIFIED — انجام نشده** |
| رمزگشایی Backup واقعی از Cloud | **NOT VERIFIED — انجام نشده** |
| Restore روی Mongo ایزوله | **NOT VERIFIED — انجام نشده** |

## نکته فنی
`backup-mongo.sh` از `--trust-model always` استفاده می‌کند. دلیل: کلید عمومی روی VPS امضا نشده است. اثر: GPG هر کلیدی را که با Recipient بخواند می‌پذیرد. پس Recipient باید Fingerprint کامل باشد. پیشنهاد: بررسی `gpg --list-keys <FPR>` برابر Fingerprint بالا قبل از هر اجرا (TODO).

## انقضا و کلیدهای قدیمی
- تاریخ انقضای کلید: NOT VERIFIED. باید در جدول `INFRASTRUCTURE-OPEN-ITEMS.md` ثبت شود.
- کلید قدیمی تا اثبات Restore همه Backupهای قدیمی حذف نشود.
- بدون کلید خصوصی، Backup بی‌فایده است (R-09). نسخه مستقل کلید: مسئولیت مالک.

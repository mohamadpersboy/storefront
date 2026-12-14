# Reconciliation GitHub ↔ VPS (Phase 9.5)

- آخرین بررسی: 2026-12-14 — Commit مرجع GitHub: `62b1991` روی `docker-migration`.
- این سند فقط‌خواندنی است. هیچ چیزی روی VPS تغییر نکرده است.
- **سمت VPS: NOT_VERIFIED.** این چت به VPS دسترسی ندارد. برای پر کردن ستون VPS، مالک باید `scripts/vps/reconcile-readonly.sh` را اجرا و خروجی را بدهد (فقط‌خواندنی، بدون Secret).

## جدول تفاوت‌ها

| Component | GitHub (VERIFIED از کد) | VPS | وضعیت | ریسک | اقدام لازم |
|---|---|---|---|---|---|
| Commit مستقر | `62b1991` | ? | NOT_VERIFIED | Medium | اجرای اسکریپت reconcile |
| Working tree VPS | — | ? | NOT_VERIFIED | Medium | همان اسکریپت (`git status --porcelain`) |
| `backup-mongo.sh` | موجود، ۱۵۴ خط | ادعا: موجود | NOT_VERIFIED | Low | مقایسه SHA-256 با اسکریپت |
| `backup-tools` در `/opt/storefront/backup-tools` | هیچ ارجاعی در Repo نیست | ? | UNKNOWN | Medium | اسکریپت reconcile؛ اگر فایل فقط روی VPS است، به Repo منتقل شود |
| `app` read_only | ندارد (F1 باز) | ? | NOT_VERIFIED | Medium | F1 |
| `app` mem/cpu/pids | ندارد (F2 باز) | ? | NOT_VERIFIED | Medium | F2 |
| `mongo` read_only، cap_drop، mem_limit | دارد | ? | NOT_VERIFIED | Low | `docker inspect` |
| Nginx `/media` | عمداً ندارد (Media روی ParsPack) | ? | DIFFERENT از Master Prompt | Low | Master Prompt اصلاح شد |
| Timer Backup | وجود ندارد | ? | NOT_DEPLOYED | — | طبق طراحی (بند زمان‌بندی) |
| کلید عمومی GPG | Fingerprint در Repo نیست | ادعا: وارد شده | NOT_VERIFIED | Medium | اسکریپت reconcile |
| کلید خصوصی GPG روی VPS | — | ادعا: ندارد | NOT_VERIFIED | **High** اگر وجود داشته باشد | اسکریپت reconcile (شمارش `sec`) |
| ParsPack S3 / Google Drive | هیچ کد Upload نیست | تست فایل آزمایشی PASS (ادعای مالک) | NOT_VERIFIED در Repo | — | فقط شواهد قبلی؛ Backup واقعی نیست |
| Risk Register | فایل در Repo نیست | — | UNKNOWN | Medium | مالک فایل را بدهد |

## تعارض‌های مستنداتی (بند ۸ پرامپت)

| # | تعارض | نتیجه |
|---|---|---|
| 1 | Master Prompt فاز ۱۰ را با `age`/`gpg` می‌نویسد | FIXED IN DOCUMENTATION (تصمیم: فقط GPG؛ `age` منسوخ) |
| 2 | طرح جدید GPG | هماهنگ شد (`PHASE10-ENCRYPTION-GPG.md`) |
| 3 | `CLAUDE.md` هیچ بخش فاز ۱۰ ندارد | FIXED IN DOCUMENTATION (بخش اضافه شد) |
| 4 | Local Backup هنوز Upload ندارد | تأیید از کد؛ مستند شد |
| 5 | تست S3/Drive موفق، Backup واقعی نه | مستند شد؛ NOT VERIFIED برای Backup واقعی |
| 6 | کلید عمومی روی VPS، خصوصی نه | NOT_VERIFIED تا اجرای اسکریپت |
| 7 | Restore کامل انجام نشده | تأیید؛ Runbook نوشته شد، اجرا نشده |
| 8 | تفاوت نسخه GitHub و VPS | NOT_VERIFIED |
| 9 | `MONGO-VPS-RUNBOOK.md` با Replica Set فعلی | NOT_VERIFIED (متن با `docker-compose.mongo.yml` مقایسه نشده است؛ باز) |
| 10 | وضعیت فاز ۹ با مستند اولیه | تفاوت‌ها در `PHASE9-INFRASTRUCTURE-STATUS.md` |
| 11 | **جدید:** پرامپت می‌گوید وضعیت `LOCAL_COMPLETE` «ثبت می‌شود» | کد: `LOCAL_COMPLETE` فقط در stdout چاپ می‌شود. `status.json` مقدار `PENDING` دارد. FIXED IN DOCUMENTATION، سپس **FIXED IN REPOSITORY** در Phase 10.1.2 (کد + تست) |
| 12 | **جدید:** `--trust-model always` در `backup-mongo.sh` | FIXED IN REPOSITORY (Phase 10.1.2): Fingerprint کامل اجباری + پین + بررسی بسته‌ها؛ `--trust-model always` عمداً مانده. روی VPS NOT VERIFIED |

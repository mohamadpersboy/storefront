# Phase 9 — وضعیت زیرساخت (Nginx، SSL، Monitoring، Compose)

آخرین بررسی: 2026-12-14 — Commit مرجع: `62b1991`. جزئیات اجرایی: `PHASE9-EDGE-RUNBOOK.md` (تکرار نشده).
وضعیت رسمی گیت (مالک): **PASS WITH DOCUMENTED LIMITATIONS — Conditional Gate Status.** تکمیل کامل یا تأیید Production نیست.

## VERIFIED از کد (Commit بالا)
| مورد | یافته |
|---|---|
| `app` | `restart: unless-stopped`، `cap_drop: ALL`، `no-new-privileges`، Healthcheck روی `/api/ready`، لاگ ۱۰m×۳، پورت فقط `127.0.0.1:3000`، شبکه `default`+`db` |
| `app` — کمبود | **بدون `read_only`** (F1) و **بدون `mem_limit`/`cpus`/`pids_limit`** (F2) |
| `nginx` | `read_only`، `cap_drop: ALL`، `mem_limit 256m`، `pids 256`، فقط روی شبکه `default` (به Mongo دسترسی ندارد) |
| `mongo` | `--replSet=rs0`، `--keyFile`، `wiredTigerCacheSizeGB`، بدون `ports`، شبکه `db` با `internal: true`، `read_only`، `cap_drop`، `mem_limit` |
| Nginx | HTTP/2، gzip، Rate Limit (OTP ۲۰/دقیقه، auth ۶۰/دقیقه، upload ۳۰/دقیقه، عمومی ۳۰/ثانیه)، `client_max_body_size` پیش‌فرض ۲m و برای upload بیشتر، Cache برای `/_next/static/` |
| `/media` در Nginx | **وجود ندارد (عمدی).** با Master Prompt قدیمی تفاوت دارد؛ Master Prompt اصلاح شد |
| SSL | Let's Encrypt با Certbot کانتینری؛ Timer `03,15:17`؛ Reload فقط در صورت تمدید واقعی |
| Monitoring | `monitor.sh` هر ۶۰ ثانیه: کانتینرها، `/api/health` و `/api/ready`، HTTPS، انقضای گواهی، دیسک، RAM، CPU؛ Hook هشدار |
| `/api/health` | Liveness. بدون DB، بدون Secret. مناسب Uptime خارجی |
| `/api/ready` | Readiness. اتصال به Mongo را می‌سنجد؛ در خطا ۵۰۳ بدون جزئیات |

## NOT VERIFIED (نیاز به VPS)
وضعیت واقعی کانتینرها/Healthcheck، محدودیت‌های Runtime، پورت‌ها، تاریخ گواهی (ادعای قبلی: تا 2027-03-09)، کارکرد Timerها، کانال هشدار واقعی. از `reconcile-readonly.sh` پر می‌شود.

## TODO / ریسک
- F1: `read_only` برای app (روش B تست شد؛ تصمیم نهایی با ISR flush تعارض F3 دارد).
- F2: محدودیت منابع app (پیشنهاد تأییدنشده: 1536m / 3 CPU / 512 PID).
- F3: Cache تصاویر روی Volume — Compose-only، Staging PASS 16/16؛ روی Production NOT VERIFIED.
- Monitoring وضعیت Backup را نمی‌سنجد.
- `/api/health` فقط Liveness است؛ برای Mongo از `/api/ready` استفاده شود.

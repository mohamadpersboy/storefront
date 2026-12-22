# F1 — Runbook Staging مستقل (`read_only` + `isrFlushToDisk=false`)

هدف: اجرای واقعی `staging-app` با `read_only: true` روی Staging مستقل، بدون دست‌زدن به Production.
وضعیت اجرا: هنوز اجرا نشده. این Runbook فهرست مرحله‌هاست. هر مرحله با مالک و یکی‌یکی اجرا و نتیجه‌اش ثبت می‌شود.

## قوانین
- فقط Staging: پروژه `storefront-staging`، کانتینرهای `staging-app` و `staging-mongo`، پوشه `/opt/storefront-staging`.
- هیچ دستوری روی `storefront-app`، `storefront-mongo`، Volumeها یا شبکه `storefront_db`.
- هیچ تغییری در Nginx، DNS یا Production.
- دسترسی به Staging فقط با SSH Tunnel: `ssh -L 3100:127.0.0.1:3100 <user>@<vps>` سپس `http://localhost:3100`.
- پیامک فقط به شماره مالک. Zarinpal فقط Sandbox. Cron فقط دستی.
- هر تست شبیه‌سازی‌شده یا Mock نباید «Runtime Test» نامیده شود.

## مراحل
1. پیش‌بررسی (فقط‌خواندنی): وضعیت Production، منابع، پورت ۳۱۰۰ آزاد، Image Staging در GHCR.
2. `git pull --ff-only` در `/opt/storefront/repo` (فقط فایل‌های مخزن).
3. `sudo bash scripts/staging/staging-setup.sh` (فقط `/opt/storefront-staging` را می‌سازد؛ فایل Production را فقط می‌خواند).
4. Pull همان Image Mongo (قبلاً Pull شده) و بالا آوردن `staging-mongo`.
5. `mongo-bootstrap.sh` با `STOREFRONT_DIR=/opt/storefront-staging MONGO_CONTAINER=staging-mongo`.
6. بالا آوردن `staging-app` با `IMAGE_TAG=staging-isr0-<full sha>`.
7. بررسی `docker inspect` (read_only، tmpfs، سقف‌ها)، سلامت و Tunnel.
8. Runtime Testها (ISR، تصویر، لاگ EROFS، Restart، قطع MongoDB و `ISR_STRICT`، آپلود تصویر، OTP، سفارش و پرداخت Sandbox، Production دست‌نخورده).
9. گزارش: `Phase-9/F1-Runtime-Test-Report.md`.

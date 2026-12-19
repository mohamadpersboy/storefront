# Phase 10.3 — دسترسی کنترل‌شده به Docker برای کاربر Backup (طراحی، پیاده‌سازی در Repository، بررسی امنیتی مستقل لازم)

> وضعیت: کد و تست Synthetic در Repository. نصب نشده، فعال نشده، روی VPS اجرا نشده. **قبل از نصب باید بازبینی امنیتی مستقل انجام شود.**

## تصمیم مالک
کاربر `storefront-backup` عضو گروه `docker` نمی‌شود (معادل root است). هیچ `sudo` هم برای او تعریف نمی‌شود.

## مدل تهدید
مهاجم کد یا Credential کاربر `storefront-backup` را در اختیار می‌گیرد (مثلاً از طریق آسیب‌پذیری در `rclone`، `curl` یا Python). هدف: او نتواند Docker دلخواه اجرا کند، به Container دیگر برسد، Root شود یا از Container حساس چیزی جز آنچه Backup نیاز دارد بخواند.

## طراحی
1. **Broker ثابت‌کار** (`scripts/backup/broker/docker-broker.py`): با Socket Activation در systemd (`Accept=yes`) برای هر اتصال یک فرایند root اجرا می‌شود. Socket در `/run/storefront-backup-broker-<env>.sock` با `SocketMode=0600` و مالک `storefront-backup` است؛ علاوه بر آن `SO_PEERCRED` بررسی می‌شود.
2. **Allowlist دقیق (برابری کامل Argv، نه الگو):** فقط چهار دستور، فقط برای Container که **Unit ریشه‌ای** مشخص می‌کند (نه Client):
   `inspect C` (خروجی حذف می‌شود، چون Env کانتینر ممکن است Secret داشته باشد؛ فقط کد خروج برمی‌گردد)، `exec C mongodump --version`، `exec -i C mongosh --quiet --nodb --file /dev/stdin`، `exec -i C sh -c <DUMP_SH ثابت>`.
3. **اعتبارسنجی stdin با قالب ثابت، پیش از شروع Docker:** برای `mongosh` فقط دو قالب (Inventory و استخراج کلید تصویر) با جاگذاری فقط‌-URI/DB/Base URL با الگوی سخت‌گیرانه؛ برای Dump فقط `uri: "mongodb://…"`. هر Statement اضافه، `require`، `load`، URI دیگر یا Host دیگر رد می‌شود. سقف ۱ MiB.
4. **محیط تمیز:** Docker با Environment حداقلی اجرا می‌شود؛ هیچ مقداری از Client (مثل `DOCKER_HOST`) منتقل نمی‌شود. بدون `shell=True`.
5. **Shim:** `scripts/backup/shim/docker` فقط درخواست را به Socket می‌فرستد و خروجی/کد خروج را برمی‌گرداند. `backupctl` در حالت `BACKUP_DOCKER_MODE=broker` آن را اول PATH می‌گذارد؛ در صورت نبود Broker **بدون بازگشت به Docker مستقیم** شکست می‌خورد (تست دارد).
6. **سخت‌سازی Unit:** `NoNewPrivileges`، `CapabilityBoundingSet=` (خالی)، `RestrictAddressFamilies=AF_UNIX`، `ProtectSystem=strict`، `SystemCallFilter=@system-service`، `MemoryDenyWriteExecute`، `MaxConnections=4`، Timeout.
7. **سرویس‌های Backup** بدون `SupplementaryGroups`، بدون sudo و با `NoNewPrivileges=yes` ماندند.

## تست‌های انجام‌شده (Synthetic، Docker ساختگی)
۱۸ دستور/Argv مخرب (run با Mount، `-u root`، `--privileged`، `cp`، `-H tcp://`، Container دیگر، `sh -c id`، الحاق `; id`، `bash -c`، ورودی خالی…) → کد ۱۲۶ و **Docker هرگز فراخوانی نشد**؛ هدرهای خراب/بزرگ؛ Peer اشتباه؛ Broker بدون پیکربندی؛ stdin بزرگ؛ ۸ نمونه stdin مخرب (`child_process`، `load`، `dropDatabase`، URI/Host دیگر…)؛ تولیدکننده‌های واقعی (`backup-mongo.sh`، `images.py`) پذیرفته می‌شوند؛ DUMP_SH بایت‌به‌بایت با `backup-mongo.sh` برابر است؛ اجرای کامل `backupctl run` فقط از مسیر Broker با ثبت منبع هر فراخوانی Docker؛ نبود Broker = شکست بسته؛ نبود `SupplementaryGroups=docker` در همه Unitها.

## ریسک باقی‌مانده (صادقانه)
- **NOT VERIFIED روی VPS:** رفتار واقعی `docker` CLI، Socket Activation، `PrivateDevices`/`SystemCallFilter`/`MemoryDenyWriteExecute` با Python و Docker واقعی، `SO_PEERCRED` در Unit واقعی.
- Broker با Root اجرا می‌شود. سطح حمله = پارس‌کردن یک سطر JSON و مقایسه Argv/Regex؛ باگ در `allowed`/`stdin_ok` مستقیماً مرز امنیتی است ← نیازمند بازبینی مستقل و Fuzz.
- کاربر Backup همچنان می‌تواند با Credential پایگاه‌داده (نقش Backup) داده را از Mongo بخواند؛ این ذاتی کار Backup است.
- Regex قالب‌ها باید با تغییر `backup-mongo.sh`/`images.py` هماهنگ بماند (تست‌ها هشدار می‌دهند؛ تغییر سخت‌گیرانه‌تر Broker نیاز به نصب مجدد دارد).
- `restore` و `stats` عمداً مستقیم Docker می‌خواهند (ماشین/اپراتور ایزوله)، نه سرویس Backup.

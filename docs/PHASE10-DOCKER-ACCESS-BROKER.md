# Phase 10.3 — دسترسی کنترل‌شده به Docker برای کاربر Backup (طراحی، پیاده‌سازی در Repository، بررسی امنیتی مستقل لازم)

> وضعیت: کد و تست Synthetic در Repository. نصب نشده، فعال نشده، روی VPS اجرا نشده. **قبل از نصب باید بازبینی امنیتی مستقل انجام شود.**

## تصمیم مالک
دو حساب مستقل `storefront-backup-staging` و `storefront-backup-production` تعریف می‌شوند. هیچ‌کدام عضو گروه `docker` نیستند (معادل root است) و هیچ `sudo` برای آن‌ها تعریف نمی‌شود.

## مدل تهدید
مهاجم کد یا Credential کاربر `storefront-backup` را در اختیار می‌گیرد (مثلاً از طریق آسیب‌پذیری در `rclone`، `curl` یا Python). هدف: او نتواند Docker دلخواه اجرا کند، به Container دیگر برسد، Root شود یا از Container حساس چیزی جز آنچه Backup نیاز دارد بخواند.

## طراحی
1. **Broker ثابت‌کار** (`scripts/backup/broker/docker-broker.py`): با Socket Activation پایدار در systemd (`Accept=no`) یک فرایند root برای هر Environment اجرا می‌شود و Socket گوش‌دهنده را از FD شماره ۳ می‌گیرد. Socket در `/run/storefront-backup-broker-<env>.sock` با `SocketMode=0600` و مالک همان حساب مختص محیط است؛ علاوه بر آن `SO_PEERCRED` بررسی می‌شود.
2. **Allowlist دقیق (برابری کامل Argv، نه الگو):** فقط چهار دستور، فقط برای Container که **Unit ریشه‌ای** مشخص می‌کند (نه Client):
   `inspect C` (خروجی حذف می‌شود، چون Env کانتینر ممکن است Secret داشته باشد؛ فقط کد خروج برمی‌گردد)، `exec C mongodump --version`، `exec -i C mongosh --quiet --nodb --file /dev/stdin`، `exec -i C sh -c <DUMP_SH ثابت>`.
3. **اعتبارسنجی stdin با قالب ثابت + مقصد مجاز، پیش از شروع Docker:** برای `mongosh` فقط دو قالب (Inventory و استخراج کلید تصویر)؛ برای Dump فقط `uri: "mongodb://…"`. URI با Parser واقعی و تطبیق دقیق با `BROKER_MONGO_HOSTS`/`BROKER_MONGO_RS` (Unit ریشه‌ای) بررسی می‌شود؛ هر Host/Port/RS/مسیر/پارامتر دیگر، Userinfo مبهم، Fragment، پارامتر تکراری رد می‌شود (10.3.1). سقف stdin ۱ MiB.
3b. **Deadline مطلق (10.3.1):** Header 5s، کل دریافت درخواست 30s، Timeout ارسال 60s، مستقل از Timeout اجرای Docker؛ پس از هر شکست دریافت، Deny و بستن اتصال بدون اجرای Docker.
4. **محیط ثابت:** Docker با Environment ثابت اجرا می‌شود (`DOCKER_HOST=unix:///var/run/docker.sock`، `DOCKER_CONTEXT=default`، `DOCKER_CONFIG` و `HOME` ناموجود)؛ هیچ مقداری از Client منتقل نمی‌شود. بدون `shell=True`.
5. **Shim:** `scripts/backup/shim/docker` فقط درخواست را به Socket می‌فرستد و خروجی/کد خروج را برمی‌گرداند. `backupctl` در حالت `BACKUP_DOCKER_MODE=broker` آن را اول PATH می‌گذارد؛ در صورت نبود Broker **بدون بازگشت به Docker مستقیم** شکست می‌خورد (تست دارد).
6. **سخت‌سازی Unit:** `NoNewPrivileges`، `CapabilityBoundingSet=` (خالی)، `RestrictAddressFamilies=AF_UNIX`، `ProtectSystem=strict`، `SystemCallFilter=@system-service`، `MemoryDenyWriteExecute`، حداکثر ۴ Worker هم‌زمان، Token Bucket داخلی با نرخ ۳۲ اتصال/ثانیه و Burst برابر ۶۴، Backlog محدود ۶۴، Timeout و Restart کنترل‌شده.
7. **سرویس‌های Backup** بدون `SupplementaryGroups`، بدون sudo و با `NoNewPrivileges=yes` ماندند.

## تست‌های انجام‌شده (Synthetic، Docker ساختگی)
۱۸ دستور/Argv مخرب (run با Mount، `-u root`، `--privileged`، `cp`، `-H tcp://`، Container دیگر، `sh -c id`، الحاق `; id`، `bash -c`، ورودی خالی…) → کد ۱۲۶ و **Docker هرگز فراخوانی نشد**؛ هدرهای خراب/بزرگ؛ Peer اشتباه؛ Broker بدون پیکربندی؛ stdin بزرگ؛ ۸ نمونه stdin مخرب (`child_process`، `load`، `dropDatabase`، URI/Host دیگر…)؛ تولیدکننده‌های واقعی (`backup-mongo.sh`، `images.py`) پذیرفته می‌شوند؛ DUMP_SH بایت‌به‌بایت با `backup-mongo.sh` برابر است؛ اجرای کامل `backupctl run` فقط از مسیر Broker با ثبت منبع هر فراخوانی Docker؛ نبود Broker = شکست بسته؛ نبود `SupplementaryGroups=docker` در همه Unitها.

## ریسک باقی‌مانده (صادقانه)
- **NOT VERIFIED روی VPS:** رفتار واقعی `docker` CLI، Socket Activation، `PrivateDevices`/`SystemCallFilter`/`MemoryDenyWriteExecute` با Python و Docker واقعی، `SO_PEERCRED` در Unit واقعی.
- Broker با Root اجرا می‌شود. سطح حمله = پارس‌کردن یک سطر JSON و مقایسه Argv/Regex؛ باگ در `allowed`/`stdin_ok` مستقیماً مرز امنیتی است ← نیازمند بازبینی مستقل و Fuzz.
- کاربر Backup همچنان می‌تواند با Credential پایگاه‌داده (نقش Backup) داده را از Mongo بخواند؛ این ذاتی کار Backup است.
- Regex قالب‌ها باید با تغییر `backup-mongo.sh`/`images.py` هماهنگ بماند (تست‌ها هشدار می‌دهند؛ تغییر سخت‌گیرانه‌تر Broker نیاز به نصب مجدد دارد).
- `restore` و `stats` عمداً مستقیم Docker می‌خواهند (ماشین/اپراتور ایزوله)، نه سرویس Backup.


> بازبینی امنیتی و سخت‌سازی 10.3.1 و فهرست محدودیت‌ها: `docs/PHASE10.3.1-BROKER-SECURITY-REVIEW.md`. تصمیم فعلی: آماده نصب نیست.

## Phase 10.3.2 — اعتبارسنجی ایزوله (Runtime واقعی)
جزئیات و شواهد: `docs/PHASE10.3.2-ISOLATED-VALIDATION.md`. خلاصه (Run واقعی روی VM یک‌بارمصرف GitHub با Docker 28.0.4 و systemd 255):
- **VERIFIED با Docker/systemd/MongoDB واقعی:** Allowlist و رد دستورهای مخرب بدون هیچ Event Docker؛ Context و Environment Client نادیده گرفته می‌شود؛ مقصد Production در Broker Staging رد می‌شود؛ `Accept=yes` و محدودیت `MaxConnections=4` در این بخش، رفتار تاریخی Phase 10.3.2 است و با معماری Phase 10.3.4 جایگزین شده است.، Crash/Restart/Stop/Start Socket؛ همه گزینه‌های Hardening در Runtime (`/proc`، cgroup، Namespace)؛ `LoadCredential` برای `backupctl` (بدون گروه docker)؛ `mongosh/mongodump/mongorestore` واقعی و Restore ایزوله با مقایسه مستقل؛ Fuzz محدود (536 درخواست) بدون Mismatch.
- **رفتارهای مشاهده‌شده:** (۱) `Requires=docker.service` یک Docker متوقف‌شده را با درخواست بعدی دوباره راه می‌اندازد. (۲) پس از Burst بزرگ اتصال، سرویس ≈12 ثانیه مختل می‌شود. (۳) Credential سیستمی `root:root 0440` + ACL است، نه مالک کاربر سرویس؛ `backupctl` یک کپی خصوصی در `RuntimeDirectory` می‌سازد.
- **NOT VERIFIED/UNKNOWN:** Ubuntu 22.04 و systemd 249 (VPS)، Remoteهای واقعی، Fuzz طولانی، Slow-reader با Docker واقعی. **Broker مجوز نصب ندارد.**


## Phase 10.3.4 — جداسازی محیط‌ها و Broker پایدار

### هویت و فایل‌سیستم
- حساب‌های سرویس مستقل: `storefront-backup-staging` و `storefront-backup-production`؛ گروه هر حساب نیز مستقل است.
- Socket Staging فقط مالک Staging را می‌پذیرد و Socket Production فقط مالک Production را؛ `SO_PEERCRED` همان UID مختص محیط را بررسی می‌کند.
- تنظیمات در `/etc/storefront/staging/` و `/etc/storefront/production/` جدا هستند. هر محیط `rclone.conf` مختص خود دارد و فایل آن فقط برای همان حساب قابل خواندن است.
- Credentialهای MongoDB جدا باقی می‌مانند و هر واحد `backupctl` فقط `LoadCredential` مربوط به محیط خودش را می‌گیرد.
- Staging فقط `/opt/storefront-staging/backups` و Production فقط `/opt/storefront/backups` را در `ReadWritePaths` دارد. Unitهای Watch نیز همین مرزبندی را رعایت می‌کنند.
- مسیر ابزارهای Backup مشترک و فقط‌خواندنی است و مالکیت آن root باقی می‌ماند.

### Socket Activation و کنترل فشار
- هر Socket با `Accept=no` به یک سرویس پایدار هم‌نام فعال می‌شود؛ دیگر برای هر اتصال فرایند root جدا ساخته نمی‌شود.
- Broker از FD گوش‌دهنده‌ای که systemd تحویل می‌دهد استفاده می‌کند، حداکثر ۴ اتصال را هم‌زمان پردازش می‌کند و اتصال اضافی را سریع با کد ۱۲۶ رد می‌کند.
- Token Bucket داخلی: نرخ ۳۲ اتصال در ثانیه و Burst برابر ۶۴؛ Backlog سوکت ۶۴ است. تعداد Thread/Workerها محدود است و صف نامحدود ایجاد نمی‌شود.
- محدودیت Trigger systemd عمداً غیرفعال نشده است. چون سرویس پس از اولین Activation پایدار می‌ماند، Burst اتصال دیگر به صدها بار Activation سرویس تبدیل نمی‌شود.
- سرویس Broker با `Restart=on-failure` و سقف Start کنترل‌شده اجرا می‌شود. `BindsTo=docker.service` و `BindsTo=storefront-backup-broker-<env>.socket` همراه با `After` متناظر انتخاب شده‌اند: با توقف Docker یا Socket، پردازش Broker هم متوقف می‌شود؛ Socket پس از راه‌اندازی مجدد، FD تازه را به پردازش تازه تحویل می‌دهد. درخواست بعدی نیز سرویس را همراه Docker فعال می‌کند.

### آزمون پذیرش Phase 10.3.4
- تست‌های واقعی روی Ubuntu 22.04 / systemd 249 و Ubuntu 24.04 / systemd 255 اجرا می‌شوند.
- آزمون‌های منفی A14/A15 باید ثابت کنند UID Staging نه به Broker Production وصل می‌شود، نه فایل rclone Production را می‌خواند و نه در مسیر Backup Production می‌نویسد؛ دسترسی‌های مثبت محیط خودش نیز باید برقرار باشد.
- آزمون‌های B باید `Accept=no`، سقف Worker، Timeout و آزادشدن Worker، Restart پس از Crash، Burst ۹۶۰ اتصال بدون `trigger-limit-hit` و موفقیت درخواست معتبر بعد از Burst را ثابت کنند.
- این تغییرات فقط در Repository و Runner ایزوله‌اند؛ نصب/فعال‌سازی روی VPS یا Backup/Upload/Restore واقعی جزو این فاز نیست.

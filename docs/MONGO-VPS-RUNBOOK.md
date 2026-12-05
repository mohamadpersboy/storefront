# Runbook — MongoDB روی VPS (Phase 6.1: اجرای کنترل‌شده)

> فقط محیط **غیر Production**. هیچ سرویسی به این Mongo وصل نمی‌شود. برنامه Production همچنان به Atlas وصل است.
> `mongod` میزبان (`127.0.0.1:27017`) متعلق به پروژه `shanilo` است. به آن دست نزن و به آن وصل نشو.
> رمزها را هرگز در چت، Git یا گزارش ننویس.
> بعد از هر مرحله **خروجی را برای من بفرست** و منتظر بمان. من تأیید می‌کنم، بعد مرحله بعد.

## قواعد این Runbook
1. هر مرحله مشخص می‌کند: چه چیزی روی VPS تغییر می‌کند، معیار توقف چیست، بازگشت چیست.
2. اگر معیار توقف دیده شد، **همان‌جا بایست** و خروجی را بفرست. ادامه نده.
3. قبل و بعد از هر مرحله «نوشتنی» سلامت برنامه Production را ببین:
   ```bash
   sudo docker inspect -f '{{.Name}} {{.State.Status}} {{.State.Health.Status}}' storefront-app
   free -m
   ```
   اگر `storefront-app` سالم (`healthy`) نیست یا `MemAvailable` زیر ۱ GiB است، **توقف**.
4. فقط روی Branch `docker-migration` (`git pull --ff-only`). به `main` دست نزن.
5. `docker compose down -v` و `docker volume rm` داده Mongo را پاک می‌کنند. فقط وقتی مجاز است که من بگویم.

## نمای کلی مراحل
| مرحله | چه می‌کند | تغییر روی VPS | اختلال برای Production |
|---|---|---|---|
| A | Preflight سخت‌شده | یک فایل گزارش `0600` در `/root/vps-preflight/` | ندارد |
| B | محاسبه Cache | **هیچ** (من محاسبه می‌کنم) | ندارد |
| C | `vm.max_map_count` (اختیاری) | یک تنظیم کرنل | ندارد |
| D | فایل‌ها و Secretها | فایل زیر `/opt/storefront` | ندارد |
| E | دریافت Image | لایه‌های Image (دیسک) | ندارد |
| F | بالا آوردن Mongo + Bootstrap | کانتینر، Volume، شبکه | ندارد (حافظه و CPU) |
| G | Verify | **هیچ** (فقط‌خواندنی) | ندارد |
| H | Persistence | فقط کانتینر Mongo Restart می‌شود | ندارد |
| I | تمرین Migration | DBهای `*_rehearsal_*` داخل همین Mongo | ندارد |
| J | Reboot (اختیاری) | Reboot کامل VPS | **دارد** (۱ تا ۲ دقیقه) |

---

## مرحله A — Preflight سخت‌شده (فقط‌خواندنی)
**دستور دقیق (امن‌ترین پیش‌فرض):**
```bash
sudo bash /opt/storefront/repo/scripts/vps/preflight.sh
```
- گزارش در `/root/vps-preflight/preflight-<زمان>.txt` ذخیره می‌شود (پوشه `0700`، فایل `0600`، **خارج از Git**). خواندنش: `sudo cat /root/vps-preflight/preflight-*.txt`.
- نمی‌سازد، حذف نمی‌کند، Pull نمی‌کند، به `mongod` میزبان **وصل نمی‌شود**، `/opt/storefront/secrets` را **نمی‌خواند**، Environment را **چاپ نمی‌کند**.

### گزینه‌ها و پیش‌فرض‌ها
| گزینه | پیش‌فرض | اثر |
|---|---|---|
| `--compose-check` | **خاموش** | اجرای `docker compose config -q` با مقدار ساختگی (فقط بررسی نحو؛ به Daemon و شبکه کاری ندارد) |
| `--blob-test` | **خاموش** | دانلود ۲۰ MiB از بزرگ‌ترین لایه Image و دور ریختن آن، برای برآورد سرعت. **Pull نیست** و چیزی ذخیره نمی‌شود |
| `--probe-ports 80,443` | `80,443,3000,27017` | پورت‌های تست اتصال TCP. **پورت ۲۲ هرگز تست نمی‌شود** مگر اینکه صریح بنویسی |
| `--no-probe` | — | هیچ تست اتصالی نمی‌فرستد |
| `--no-mirror` | — | هیچ درخواستی به Registry نمی‌فرستد |
| `--mirror HOST` / `--image-tag TAG` | `docker.arvancloud.ir` / `8.0.4` | Registry و تگ |
| `--print-report-path` | — | فقط مسیر گزارش را چاپ می‌کند و هیچ‌چیز نمی‌نویسد |

### محل گزارش
- پیش‌فرض: `/root/vps-preflight/` (کاربر غیر root: `~/.local/state/vps-preflight/`). `PREFLIGHT_DIR=<پوشه>` پوشه و `PREFLIGHT_OUT=<فایل>` فایل را عوض می‌کند.
- مسیر صریح فقط وقتی پذیرفته می‌شود که: مطلق باشد، **داخل هیچ مخزن Git نباشد**، پوشه‌اش برای گروه یا دیگران قابل نوشتن نباشد (پس `/tmp` رد می‌شود)، مالکش root یا خودت باشد، فایل **از قبل وجود نداشته باشد** و Symlink نباشد. هیچ فایلی بازنویسی نمی‌شود.
- مجوز فایل بعد از ساخت `0600` بررسی و چاپ می‌شود.

### اثر شبکه‌ای (خارجی)
- **Registry** (مگر `--no-mirror`): `GET /v2/`، یک درخواست احراز هویت ناشناس (بدون هیچ Credential)، و دریافت Manifest. با `--blob-test` یک `GET` Range برای ۲۰ MiB.
- **تست اتصال:** یک SYN به `<IP عمومی خودِ سرور>:<پورت>` و بستن فوری؛ هیچ داده‌ای نمی‌فرستد. ممکن است در لاگ Firewall یا IDS دیده شود. روی ۸۰ و ۴۴۳ ممکن است یک خط خطای «اتصال بدون درخواست» در لاگ وب‌سرور بنویسد. (۲۲ به این دلیل پیش‌فرض نیست: یک خط `preauth` در لاگ SSH می‌نویسد و ممکن است برای `fail2ban` رویداد بسازد.)
- هیچ‌چیز دیگری از سرور خارج نمی‌شود.

### تضمین‌های امنیتی
- **پروسه‌ها:** فقط PID، کاربر، نام فایل اجرایی (`comm`)، RSS، CPU و Thread. **هیچ آرگومان خط فرمانی چاپ نمی‌شود.**
- **`mongod` میزبان:** فقط مقدار `--dbpath`، `--port`، `--bind_ip`، `--wiredTigerCacheSizeGB`، `--replSet`، `--config` و فقط وقتی شکل بی‌خطر دارند (حروف، رقم، `. / , : - _`). تعداد بقیه آرگومان‌ها چاپ می‌شود، نه خودشان. کلیدهای مجاز Config: `dbPath`، `cacheSizeGB`، `bindIp`، `bindIpAll`، `port`، `authorization`، `engine`، `replSetName`، `oplogSizeMB`، `enabled`.
- **`/etc/docker/daemon.json`:** هرگز خام چاپ نمی‌شود. فقط فیلدهای تأییدشده (`live-restore`، `log-driver`، `log-opts.max-size/max-file`، `storage-driver`، `data-root`، `iptables` و…). Mirrorها فقط `scheme://host`. بقیه کلیدها **فقط نام** (مثلاً `proxies`، `auths`) بدون مقدار.
- **شبکه ایمنی:** کل خروجی از یک فیلتر عبور می‌کند که Credential در URI، مقدار `token/password/secret/api-key` و هدر `Bearer/Basic` را `***` می‌کند. این فیلتر **لایه دوم** است، نه کنترل اصلی.

### محدودیت‌ها (صادقانه)
- فیلتر Regex هر شکل ممکن Secret را نمی‌گیرد؛ به همین دلیل Allowlist کنترل اصلی است.
- خروجی شامل IP سرور، نام کانتینرها، شبکه‌ها و Volumeها و پورت‌های شنود است. **قبل از چسباندن در چت یک‌بار بخوانش.**
- `docker compose version` و `docker info` اجرا می‌شوند (فقط خواندن). `docker stats` چند ثانیه طول می‌کشد.
- فقط یک بار اجرا و Snapshot است؛ مصرف در اوج بار را نشان نمی‌دهد.
- فایل Config و حجم پوشه داده `mongod` میزبان (فقط اندازه) خوانده می‌شود؛ به خود Mongo هیچ اتصالی نیست.

### گزینه‌های اختیاری (فقط با تأیید من)
```bash
sudo bash /opt/storefront/repo/scripts/vps/preflight.sh --compose-check          # بررسی نحو Compose
sudo bash /opt/storefront/repo/scripts/vps/preflight.sh --blob-test              # تست سرعت دانلود
sudo bash /opt/storefront/repo/scripts/vps/preflight.sh --probe-ports 80,443     # فهرست دلخواه پورت
```

**معیار توقف:** `CONFLICT:` برای نام کانتینر/شبکه/Volume، یا `exit=` غیر صفر برای بررسی Compose (اگر فعال شد).
**چه بفرستم:** کل گزارش (بخش ۹ را می‌توانی جدا بفرستی).

## مرحله B — محاسبه Cache (بدون تغییر)
- من از بخش ۲، ۳ و ۴ خروجی A استفاده می‌کنم. سه دید چاپ می‌شود:
  - `conservative`: `mongod` میزبان با Cache پیش‌فرض بالقوه تا ≈۴.۳۵ GB.
  - `bounded`: سقف = ۴ برابر حجم واقعی داده روی دیسک (Cache از داده بزرگ‌تر نمی‌شود).
  - `measured`: فقط RSS فعلی.
- من یکی را پیشنهاد می‌کنم و دلیلش را می‌گویم. **تصمیم نهایی با شماست.**
- اعمال تصمیم (مرحله D): `sudo env MONGO_SIZING_MODE=<mode> bash scripts/vps/mongo-setup.sh --resize`.

## مرحله C — `vm.max_map_count` (اختیاری، تغییر کرنل)
فقط اگر A نشان داد مقدار کمتر از ۱۰۲۴۰۰ است (پیش‌فرض Ubuntu: ۶۵۵۳۰ ← هشدار هنگام شروع Mongo).
```bash
echo 'vm.max_map_count=262144' | sudo tee /etc/sysctl.d/99-mongodb.conf
sudo sysctl --system | grep max_map_count
```
- روی کل میزبان اثر دارد (`mongod` پروژه `shanilo` هم). بی‌ضرر است و فقط سقف نقشه حافظه را بالا می‌برد.
- **بازگشت:** `sudo rm /etc/sysctl.d/99-mongodb.conf && sudo sysctl -w vm.max_map_count=65530`

## مرحله D — فایل‌ها و Secretها (قابل تکرار)
```bash
sudo bash scripts/vps/mongo-setup.sh --registry docker.arvancloud.ir/library/
```
- می‌سازد: `/opt/storefront/secrets/` (`0700`)، `mongo-keyfile` (`0400`، `999:999`)، `mongo.secrets.env` (`0600`)، `mongo.compose.env`.
- رمز چاپ نمی‌شود. دوباره اجرا کردن چیزی را بازنویسی نمی‌کند.
- **معیار توقف:** هر `WARNING: only … MiB are left` یا مجوزی غیر از جدول بالا.
- **بازگشت:** `sudo rm -rf /opt/storefront/secrets /opt/storefront/mongo.compose.env` (قبل از مرحله F بی‌خطر است).
**چه بفرستم:** بخش «result» انتهای خروجی (مجوزها و مقادیر غیر Secret).

## مرحله E — دریافت Image از Mirror
```bash
df -h /var/lib/docker                                  # فضای آزاد > ۳ GB
sudo docker pull "$(sed -n 's/^MONGO_IMAGE=//p' /opt/storefront/mongo.compose.env)"
sudo bash scripts/vps/mongo-setup.sh --pin-digest      # پین با Digest
```
- فقط لایه‌های Image روی دیسک نوشته می‌شود (حجم و زمان از بخش ۸ Preflight معلوم است).
- **معیار توقف:** `denied`، `unauthorized`، `manifest unknown`، Timeout، یا پر شدن دیسک.
- **اگر Mirror جواب نداد:** روی یک ماشین با دسترسی به Docker Hub: `docker pull mongo:8.0.4 && docker save mongo:8.0.4 | gzip > mongo-8.0.4.tar.gz`، سپس `scp` و روی VPS `gunzip -c … | sudo docker load`.
- **بازگشت:** `sudo docker rmi <image>` (تا قبل از مرحله F).

## مرحله F — بالا آوردن Mongo و Bootstrap
```bash
cd /opt/storefront/repo
sudo docker compose -f docker-compose.mongo.yml --env-file /opt/storefront/mongo.compose.env up -d
sudo bash scripts/vps/mongo-bootstrap.sh
sudo docker logs --tail 40 storefront-mongo | grep -iE 'warning|error' || true
free -m; sudo docker stats --no-stream
```
- می‌سازد: کانتینر `storefront-mongo`، Volumeهای `storefront_mongo_data` و `storefront_mongo_config`، شبکه `storefront_db`.
- **پورت منتشر نمی‌شود.** شبکه `internal` است.
- **معیار توقف:** کانتینر Restart می‌شود (`docker ps` وضعیت `Restarting`)، `bootstrap` پیام `FATAL` می‌دهد، `storefront-app` ناسالم می‌شود، یا `MemAvailable` زیر ۱ GiB می‌رود.
- **توقف فوری و بی‌خطر:** `sudo docker stop storefront-mongo` (به برنامه ربطی ندارد).
- **بازگشت:** `sudo docker compose -f docker-compose.mongo.yml --env-file /opt/storefront/mongo.compose.env down` (Volume می‌ماند). حذف کامل با `down -v` **فقط با دستور من**.
**چه بفرستم:** خروجی `bootstrap` (فقط نام کاربران و نقش‌ها چاپ می‌شود)، هشدارهای `docker logs`، `docker stats`.

## مرحله G — Verify (فقط‌خواندنی)
```bash
sudo bash scripts/vps/mongo-verify.sh
```
- بررسی می‌کند: پورت‌ها، شبکه داخلی، مجوز فایل‌ها، Capability، Cache واقعی در `mongod`، Auth، نقش‌ها، Transaction و Rollback.
- **معیار توقف:** هر `FAIL`.
**چه بفرستم:** کل خروجی.

## مرحله H — Persistence (فقط کانتینر Mongo Restart می‌شود)
```bash
sudo bash scripts/vps/mongo-verify.sh --persistence
```
- `docker restart`، Stop/Start، کرش (SIGKILL از میزبان)، بازسازی کانتینر. هیچ سرویس دیگری Restart نمی‌شود.
- **معیار توقف:** هر `FAIL`، به‌ویژه «crash recovery».

## مرحله I — تمرین Migration (فقط داده مصنوعی)
```bash
sudo env REHEARSAL=1 SEED=1 NEGATIVE_TEST=1 bash scripts/mongo/rehearse.sh
```
- دو DB می‌سازد: `carpet_rehearsal_src` و `carpet_rehearsal_dst`. از Atlas یا Production Dump نمی‌گیرد.
- **معیار توقف:** `RESULT:` غیر از `IDENTICAL`، یا `NEGATIVE TEST FAILED`.
- **پاک‌سازی (فقط همین دو DB؛ بقیه رد می‌شود):**
  ```bash
  # فهرست (چیزی تغییر نمی‌کند)
  sudo bash -c 'set -a; . /opt/storefront/secrets/mongo.secrets.env; set +a; MONGO_HOSTS=mongo:27017 MONGO_RS=rs0 MONGO_ROOTUSER=$MONGO_ROOT_USER MONGO_ROOTPASS=$MONGO_ROOT_PASSWORD bash scripts/mongo/run-js.sh cleanup-rehearsal.js'
  # حذف: همان دستور با MONGO_MODE=drop (فقط بعد از تأیید من)
  ```

## مرحله J — Reboot کامل (اختیاری، پنجره تعمیر)
- `live-restore` روشن است. **Restart خود Docker** کانتینرها را نمی‌خواباند.
- **Reboot کامل VPS** همه را می‌خواباند (برنامه Production حدود ۱ تا ۲ دقیقه قطع می‌شود). با من هماهنگ کن.
- بعد از Reboot:
  ```bash
  sudo docker inspect -f '{{.State.Status}} {{.State.Health.Status}}' storefront-mongo storefront-app
  sudo bash scripts/vps/mongo-verify.sh
  ```
  هر دو باید `running healthy` شوند و Verify همه `PASS` بدهد.

---

## رشته اتصال برنامه (فاز ۹؛ الان وصل نکن)
```
mongodb://storefront_app:<MONGO_APP_PASSWORD>@mongo:27017/carpet?replicaSet=rs0&authSource=admin
```
- رمز را از `/opt/storefront/secrets/mongo.secrets.env` بخوان. در `.env.production` با مجوز `600` بگذار.
- در Production: `REQUIRE_MONGO_TRANSACTIONS=1` (هیچ بازگشت به حالت بدون Transaction).

## چه چیزهایی را **نباید** انجام دهی
- `docker compose down -v`، `docker volume rm`، `docker system prune` بدون دستور من.
- وصل کردن `storefront-app` به شبکه `storefront_db`.
- اتصال به `mongod` میزبان یا تغییر تنظیمات آن.
- `ufw allow 27017` یا هر انتشار پورت Mongo.
- اجرای `rehearse.sh` با آدرس Atlas (رد می‌شود، ولی نکن).

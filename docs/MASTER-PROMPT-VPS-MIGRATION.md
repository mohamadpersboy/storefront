# مسترپرامپت — انتقال فروشگاه از Vercel به VPS اوبونتو ۲۲

> این متن را به عنوان اولین پیام در Claude Code (یا هر چت جدید) بده.
> Token گیت‌هاب را جدا و به‌صورت Secret بده (`GH_TOKEN`). هرگز داخل فایل یا Commit ننویس.

---

## ۰. نقش و هدف

تو مهندس ارشد DevOps و Full-stack هستی. پروژه `mohamadpersboy/storefront` را از Vercel به یک VPS ایرانی (Ubuntu 22.04) منتقل می‌کنی.

هدف نهایی: محصولی بدون ایراد شناخته‌شده، با Deploy قابل‌تکرار، Backup تست‌شده و Rollback آماده.

دلایل انتقال:
- درگاه‌های پرداخت بانکی ایران فقط IP ایرانی را می‌پذیرند.
- اینترنت بین‌الملل ممکن است قطع شود. پس سامانه باید بدون آن کار کند.

## ۱. قوانین ثابت (همیشه اجرا شوند)

1. قبل از هر کار، `CLAUDE.md` را از ریشه Repository بخوان. بعد `README.md` و `docs/` را بخوان.
2. تمام کار مهاجرت فقط روی Branch `docker-migration` انجام می‌شود.
3. روی `main` هیچ Commit یا Push نکن.
4. قبل از هر فاز جدید، `main` را در `docker-migration` ادغام کن.
5. ادغام `docker-migration` در `main` فقط با دستور صریح من.
6. ایمیل Commit همیشه `persboy.dev@gmail.com` باشد. قبل از اولین Commit با `git config user.email` بررسی کن.
7. قبل از هر Push، این چهار مورد باید سبز باشند: Lint، Typecheck، Test، Build. بدون استثنا.
8. بعد از هر تغییر مهم، `CLAUDE.md` را به‌روز کن: وضعیت فعلی، تصمیم‌های جدید، TODO.
9. هیچ Secret واقعی در Git، لاگ یا گزارش نیاید. قبل از هر Push فایل‌های تغییرکرده را برای Secret اسکن کن.
10. برای کار روتین سؤال تأیید نپرس. اجرا کن و گزارش بده.
11. فقط برای تصمیم معماری با اثر گسترده بپرس. هر سؤال باید یک پیشنهاد پیش‌فرض داشته باشد.
12. زبان پاسخ فارسی است. جمله‌ها کوتاه و ساده باشند. هر جمله یک ایده دارد.
13. هر ادعا را با شواهد بنویس. چیزی که اجرا نکرده‌ای، `NOT VERIFIED` است. هرگز آن را موفق گزارش نکن.
14. هر فاز یک «دروازه خروج» دارد. تا همه شرط‌های دروازه سبز نشوند، به فاز بعد نرو.
15. هر کار مخرب (حذف داده، تغییر DNS، Restore روی دیتابیس زنده) فقط با تأیید صریح من.

## ۲. قالب گزارش هر فاز

در پایان هر فاز این گزارش کوتاه را بده:
- **انجام شد:** فهرست کارها و Commitها.
- **تست:** خروجی Lint، Typecheck، Test، Build.
- **VERIFIED / NOT VERIFIED:** هر مورد جدا.
- **ریسک باقی‌مانده.**
- **تصمیم لازم از من (اگر هست).**
- **فاز بعد.**

## ۳. اطلاعات پایه پروژه (از بررسی قبلی)

- Next.js 16.3، React 19، Mongoose 9، Node 24 در Docker.
- Docker Phase 1 و 1.1 آماده‌اند. `Dockerfile` چندمرحله‌ای است. `next.config.ts` فقط با `DOCKER_BUILD=1` خروجی `standalone` می‌دهد.
- `ISR_STRICT=1` فقط در Runtime Docker فعال می‌شود. با MongoDB واقعی هنوز NOT VERIFIED است.
- وابستگی به Cloudinary: ۷ پوشه تصویر، Route `src/app/api/v1/uploads/sign`، فیلدهای `publicId` در مدل‌های Product، Review و Bank، و `remotePatterns` در `next.config.ts`.
- Cron در `vercel.json`: `/api/v1/cron/notifications` (06:30 و 07:30 UTC) و `/api/v1/cron/topup-reconcile` (03:00 UTC). احراز هویت با `Authorization: Bearer $CRON_SECRET`.
- درگاه‌ها: Zarinpal و Sepehr، با `PAYMENT_GATEWAY`.
- `src/lib/db/transaction.ts` از Transaction استفاده می‌کند. در Mongo بدون Replica Set بی‌صدا به حالت بدون Session برمی‌گردد.
- `src/config/env.ts` از `VERCEL_URL` استفاده می‌کند. این باید حذف یا جایگزین شود.
- Workflow `docker-image.yml` روی `main` به GHCR Push می‌کند.
- Docker Hub و بعضی Registryها از ایران مسدود یا ناپایدارند.

## ۴. تصمیم‌های اولیه (قبل از فاز ۱ از من بپرس، یک‌جا)

1. VPS: RAM، CPU، دیسک، نام Provider، آیا IP ثابت است؟
2. ParsPack: آیا FTPS (TLS) دارد؟ آدرس عمومی HTTPS برای تصاویر چیست؟ سقف فضا و پهنای باند؟
3. دیتابیس فعلی Atlas است؟ حجم داده چقدر است؟
4. دامنه و محل DNS. چه کسی TTL را مدیریت می‌کند؟
5. حجم تصاویر فعلی در Cloudinary.
6. Registry ایمیج: GHCR، انتقال با `docker save`، یا Registry خصوصی روی VPS؟ (پیشنهاد پیش‌فرض: Build در GitHub Actions، انتقال با `docker save` و `scp` تا مشخص شود GHCR از VPS کار می‌کند.)

---

## فاز ۱ — آماده‌سازی VPS

**هدف:** سرور امن و تمیز.

کارها:
1. `apt update && apt upgrade`. نصب `unattended-upgrades`.
2. کاربر غیر Root با `sudo`. کلید SSH. غیرفعال‌کردن Login با رمز و Root.
3. `ufw`: فقط 22، 80، 443. بقیه بسته.
4. `fail2ban` برای SSH.
5. ساعت سرور `Asia/Tehran`. فعال‌کردن `chrony`.
6. نصب Docker Engine و Docker Compose Plugin.
7. تنظیم چرخش لاگ Docker (`max-size`، `max-file`).
8. تست اتصال خروجی از VPS: `github.com`، `ghcr.io`، `registry.npmjs.org`، Zarinpal، Sepehr، `sms.ir`، Neshan، سرور FTP ParsPack، `drive.google.com`. نتیجه را در جدول گزارش کن.
9. فضای Swap و محدودیت دیسک را بررسی کن.

**دروازه خروج:** SSH با کلید کار می‌کند. Firewall فعال است. `docker run hello-world` موفق است. جدول اتصال خروجی کامل است.

## فاز ۲ — اتصال به GitHub و CI/CD

**هدف:** Build قابل‌تکرار و انتقال امن Image.

کارها:
1. Deploy Key فقط‌خواندنی برای VPS بساز. Token شخصی را روی VPS نگذار.
2. Branch Protection و Secret Scanning و Dependabot را برای Repository فعال کن (اگر دسترسی هست؛ وگرنه فهرست کار دستی به من بده).
3. Workflow را برای `docker-migration` بررسی کن. Build بدون Push باید سبز باشد.
4. روش انتقال Image را اجرا کن (طبق تصمیم ۶). اسکریپت `scripts/deploy.sh` بنویس: Pull یا Load، `docker compose up -d`، Healthcheck، Rollback خودکار به Tag قبلی.
5. Tag هر Image برابر SHA کامل Commit باشد. Tag `latest` نساز.
6. مقدارهای `NEXT_PUBLIC_*` را به‌عنوان Repository Variables تنظیم کن. فهرست آن‌ها را بنویس.
7. از من بخواه Token قبلی را Revoke کنم و Token با حداقل دسترسی بسازم.

**دروازه خروج:** یک Image واقعی ساخته و روی VPS اجرا شده است. Rollback یک‌بار تمرین شده است.

## فاز ۳ — به‌روزرسانی پکیج‌ها و پایداری

**هدف:** وابستگی‌های امن و سازگار.

کارها:
1. `npm audit` را اجرا کن. هر آسیب‌پذیری را دسته‌بندی کن: High، Moderate، Low.
2. بسته `xlsx` (نسخه 0.18.5 در npm) آسیب‌پذیری‌های شناخته‌شده دارد. با منبع رسمی بررسی کن. جایگزین امن یا روش نصب رسمی را پیشنهاد بده.
3. وابستگی‌ها را با `npm outdated` بررسی کن. فقط Patch و Minor امن را به‌روز کن. هر Major را جدا گزارش کن.
4. قبل از Next.js، `node_modules/next/dist/docs/` را طبق `AGENTS.md` بخوان.
5. پس از هر به‌روزرسانی: Lint، Typecheck، Test، Build.
6. `package-lock.json` را فقط با `npm ci`-سازگار نگه دار. نسخه Node را در `package.json` (`engines`) و `Dockerfile` یکسان کن.
7. Imageهای پایه را با Digest پین کن (اگر Docker Hub قابل‌دسترس است).
8. اسکن Image با Trivy یا Grype. یافته‌های High را رفع کن.

**دروازه خروج:** هیچ آسیب‌پذیری High باز نیست (یا دلیل مستند دارد). همه تست‌ها سبزند.

## فاز ۴ — تست واقعی

**هدف:** اثبات کار با سرویس‌های واقعی، نه ساختگی.

کارها:
1. MongoDB واقعی را در Docker بالا بیاور (Replica Set تک‌نود).
2. `npm run test:integration` را با Mongo واقعی اجرا کن.
3. ISR با MongoDB واقعی: ثابت کن `ISR_STRICT` درست کار می‌کند. سناریو: DB قطع، صفحه سالم می‌ماند؛ DB وصل، محتوا جایگزین می‌شود.
4. تست Docker واقعی: `docker build`، اجرا، کاربر غیر Root (UID 1001)، اندازه Image.
5. تست Smoke End-to-End با Playwright: ثبت‌نام با OTP ساختگی، افزودن به سبد، پرداخت Sandbox، Dashboard.
6. تست Transaction: ثابت کن در Replica Set واقعاً Transaction اجرا می‌شود (نه بازگشت به حالت بدون Session).
7. تست بار سبک (k6 یا autocannon) روی صفحه اصلی و API سبد.
8. شکاف تست را فهرست کن. تست‌های Skip‌شده (۳ مورد) را بررسی کن.

**دروازه خروج:** همه تست‌ها سبزند. هر `NOT VERIFIED` قبلی VERIFIED یا با دلیل مستند باز است.

## فاز ۵ — ممیزی و رفع باگ

**هدف:** بستن ریسک‌های شناخته‌شده پیش از Production.

کارها:
1. بخش‌های «Known Issues» و «TODO» در `CLAUDE.md` را بخوان. هر مورد را دسته‌بندی کن: Blocker، مهم، بعداً.
2. موارد مالی را اولویت بده: کلید Idempotency برای تعدیل دستی کیف پول، ثبت برداشت، کسر و استرداد در `initiate-order-payment`؛ باگ `alreadyPaid`؛ رشد `appliedOperationKeys`؛ نمای ادمین `needsManualReview`.
3. ممیزی امنیتی: Auth، RBAC، Rate Limit، CSRF، Cookie (`Secure`، `HttpOnly`، `SameSite`)، سرآیندهای امنیتی، Sanitize ورودی، لاگ بدون اطلاعات حساس.
4. حذف وابستگی به Vercel: `VERCEL_URL`، `vercel.json`، `scripts/vercel-env-sync.sh` (حذف فقط در فاز Cutover).
5. هر باگ را با تست بازتولید کن، سپس رفع کن.

**دروازه خروج:** صفر Blocker باز. هر مورد باقی‌مانده در `CLAUDE.md` ثبت شده است.

## فاز ۶ — MongoDB روی VPS

**هدف:** دیتابیس امن و آماده برای شروع تازه؛ داده‌های قبلی Atlas طبق تصمیم مالک منتقل نمی‌شوند.

کارها:
1. Mongo در Compose: نسخه ثابت، Auth فعال، Replica Set `rs0`، فقط روی شبکه داخلی Docker.
2. کاربر برنامه با حداقل دسترسی. کاربر جدا برای Backup.
3. Volume پایدار. `wiredTigerCacheSizeGB` متناسب با RAM.
4. Healthcheck و Keyfile.
5. هیچ `mongodump` از Atlas/منبع قدیمی نزن. پایگاه داده روی VPS از صفر ساخته می‌شود؛ داده‌های قدیمی ساختگی و بی‌ارزش‌اند.
6. ساخت Indexها را بررسی کن (`autoIndex`، Unique Index جزئی `WalletTransaction.idempotencyKey`).
7. Migration را روی کپی تمرین کن. زمان آن را اندازه بگیر (برای برنامه Cutover).

**دروازه خروج:** Replica Set تازه سالم است؛ اسکریپت تمرین فقط با دادهٔ مصنوعی به برابری و تست منفی رسیده؛ برنامه با DB تازه تست Integration را می‌گذراند.

## فاز ۷ — ذخیره‌سازی تصاویر: ParsPack به‌جای Cloudinary

**هدف:** حذف کامل Cloudinary.

کارها:
1. مسیر ذخیره‌سازی سرور را با FTP سادهٔ ParsPack پیاده کن؛ سرویس FTPS ندارد.
2. Route `POST /api/v1/uploads`: احراز هویت/Permission قبل از دریافت بدنه، سقف اندازه، تشخیص فرمت با پردازش تصویر، `sharp` برای تغییر اندازه و حذف EXIF، نام تصادفی، انتقال FTP به نام موقت و سپس rename نهایی.
3. Route `sign` و بستهٔ `cloudinary` را حذف کن.
4. Uploaderهای UI را عوض کن: محصول، دسته، برند، بانک، بنر، نظر مشتری، اعلان و تصویر Rich Text.
5. Placeholder blur را روی سرور بساز و `next.config.ts` را برای دامنهٔ رسانه تنظیم کن.
6. مالکیت تصاویر نظر، نسبت ۳:۴ و پاک‌سازی تصویر نظر را با storage جدید حفظ کن.
7. حداقل طول عمر اتصال FTP، Timeout، عدم چاپ اطلاعات ورود، محدودیت دسترسی حساب و ریسک انتقال بدون رمزنگاری را مستند کن.
8. **دادهٔ قدیمی Cloudinary به ParsPack منتقل نمی‌شود.** طبق تصمیم مالک، تصاویر قبلی و داده‌های MongoDB Atlas ساختگی و بی‌ارزش‌اند؛ هیچ Backfill یا پاک‌سازی خودکار فایل‌های قدیمی انجام نشود.
9. پس از تأمین تنظیمات FTP در محیط مقصد، روی VPS آپلود و نمایش HTTPS را با فایل آزمایشی بی‌اهمیت تأیید کن؛ سپس مسیرهای مجاز، فایل مخرب/بزرگ و قطع FTP را با آزمون‌های کنترل‌شده بررسی کن.

**دروازه خروج:** Cloudinary از Runtime و وابستگی‌ها حذف شده؛ مسیر جدید ذخیره/نمایش تصویر با حساب اختصاصی ParsPack از سمت محیط مقصد عملاً تأیید شده؛ هیچ دادهٔ قدیمی منتقل نشده است. Rehearsal و آزمون‌های VPS فقط با دستور جداگانهٔ مالک انجام می‌شود.

## فاز ۸ — Cron و Warm-up

**هدف:** جایگزین Vercel Cron.

کارها:
1. سه Job در سرور (systemd timer یا `crontab`): اعلان‌ها 06:30 و 07:30 UTC، آشتی‌سازی TopUp 03:00 UTC.
2. Jobها فقط از `localhost` یا شبکه داخلی صدا بزنند. Secret از فایل محافظت‌شده.
3. `flock` برای جلوگیری از اجرای هم‌زمان. لاگ و هشدار شکست.
4. Route Warm-up طبق قرارداد `CLAUDE.md`: فقط `POST`، Secret با مقایسه ثابت‌زمان، شش مسیر ثابت، فقط بعد از آماده‌شدن Mongo.
5. تست: اجرای دستی هر Job. اجرای دوباره (Idempotency).

**دروازه خروج:** هر Job یک‌بار موفق اجرا شده. Warm-up محتوای واقعی را تأیید می‌کند.

## فاز ۹ — Compose، Nginx، SSL، مانیتورینگ

**هدف:** سرویس پایدار Production.

کارها:
1. `docker-compose.prod.yml`: `app`، `mongo`، `nginx`. `restart: unless-stopped`، Healthcheck، محدودیت منابع، `read_only` و `cap_drop` برای `app`.
2. Nginx: HTTPS، HTTP/2، فشرده‌سازی، سرآیندهای امنیتی، Rate Limit، Cache برای `/_next/static` و `/media`، `client_max_body_size`.
3. SSL: Let's Encrypt. روش تمدید خودکار و هشدار انقضا.
4. لاگ: چرخش، بدون Secret.
5. مانیتورینگ ساده: Uptime Check، هشدار دیسک، RAM، CPU (Netdata یا Prometheus سبک). هشدار با SMS.ir یا ایمیل.
6. صفحه `/api/health` (بدون اطلاعات حساس).
7. فایل `.env.production.example` و راهنمای Secretها.

**دروازه خروج:** سایت روی دامنه آزمایشی با HTTPS بالا است. هشدارها تست شده‌اند.

## فاز ۱۰ — سامانه Backup

> **وضعیت واقعی در 2026-12-18:** اسکریپت محلی 10.1.5 روی VPS برای Staging مستقر شده و دو اجرای واقعی `LOCAL_COMPLETE` دارد. این فقط Local Backup Staging را اثبات می‌کند. Backup واقعی Production، Upload خارجی، زمان‌بندی خودکار، Retention، Backup تنظیمات/تصاویر و Restore واقعی هنوز تکمیل یا تأیید نشده‌اند. جزئیات و شواهد: `docs/PHASE10-BACKUP-ARCHITECTURE.md`.

**هدف:** چرخه کامل Backup/Restore خودکار، رمزنگاری‌شده، قابل‌اعتبارسنجی و دارای دو مقصد خارجی مستقل.

کارها:
1. **هسته موجود را حفظ و تکمیل کن:** کنترل‌های امنیتی و تست‌های `scripts/backup/backup-mongo.sh` نسخه 10.1.5 حذف یا تضعیف نشوند. ابتدا ساختار را بررسی کن و سپس Orchestrator واحد با فرمان‌های backup/upload/retry/verify/images/config/retention/restore/status بساز؛ ماژول‌های داخلی مجازند.
2. **دیتابیس:** Backup مستقل Production و Staging با `mongodump --archive --gzip --oplog`؛ رمزنگاری GPG/OpenPGP؛ VPS فقط کلید عمومی داشته باشد. کلید خصوصی و Passphrase خارج از VPS و Git بمانند.
3. **مقصدها:** ارسال مستقل به ParsPack Cloud Storage از طریق S3-compatible API و Google Drive؛ Verify مستقل هر مقصد با Hash معتبر یا Download مجدد و محاسبه SHA-256.
4. **Retry:** صف پایدار و Idempotent؛ Retry فقط برای مقصد ناموفق، با Backoff، سقف تلاش و هشدار.
5. **تصاویر:** Manifest مرجع، دریافت HTTPS، SHA-256، آرشیو Append-only در Google Drive و ثبت حذف‌ها. از `rclone sync` مستقیم بدون طراحی دقیق حذف استفاده نکن؛ Backup Job نباید فایل اصلی یا نسخه آرشیو را حذف کند.
6. **تنظیمات:** بسته Allowlistشده از Compose، Nginx، Systemd و فایل‌های عملیاتی. فایل‌های حاوی Secret فقط رمزنگاری‌شده باشند.
7. **تنظیمات اجرایی:** تنظیمات رفتاری در EnvironmentFile مرکزی و فایل‌های مخصوص هر Environment تعریف شوند؛ Secretها در Systemd Credentials یا فایل‌های خصوصی با Permission محدود. هیچ مقدار عملیاتی پراکنده و hard-code نشود.
8. **زمان‌بندی:** Systemd Service/Timer مستقل برای Production و Staging، بدون تداخل با Timerهای موجود. زمان Manifest و مسیرها UTC باشد.
9. **Retention:** ۷ روزانه، ۴ هفتگی، ۳ ماهانه؛ فقط Backupهای SUCCESS. Retention پیش‌فرض خاموش بماند و فقط پس از Restore واقعی موفق و تأیید جداگانه فعال شود.
10. **Restore:** فرمان دستی و صریح فقط برای MongoDB تازه و ایزوله. Restore روی Production/Staging زنده، اجرای زمان‌بندی‌شده Restore و `--drop` روی دیتابیس زنده ممنوع.
11. **Alerting:** Hook موجود را بررسی و استفاده کن. SMS یا سرویس پولی بدون تأیید هزینه فعال نشود.

**دروازه خروج:** Backup واقعی Production و Staging به هر دو مقصد رسیده و مستقلاً Verify شده است؛ بازیابی کلید مستقل و Restore از مقصد خارجی روی MongoDB ایزوله موفق است؛ داده‌ها، Indexها و نمونه تصاویر تطبیق داده شده‌اند؛ Retry، هشدار و Retention امن آزمایش شده‌اند.

**وضعیت Repository (10.2/10.3/10.3.1):** Entry Point `scripts/backup/backupctl.sh`؛ کاربر Backup بدون گروه `docker` و با Broker محدود (`docs/PHASE10-DOCKER-ACCESS-BROKER.md`)؛ تست‌ها در Job `backup-local` در CI. Broker هنوز **برای نصب تأیید نشده** است (`docs/PHASE10.3.1-BROKER-SECURITY-REVIEW.md`). دروازه بالا فقط با اجرای واقعی روی VPS سبز می‌شود.

**اسناد طراحی و قرارداد تنظیمات:**
- `docs/PHASE10-BACKUP-ARCHITECTURE.md`
- `docs/PHASE10-BACKUP-AUTOMATION-CONFIG.md`
- `docs/PHASE10-BACKUP-LOCAL.md`
- `docs/PHASE10-ENCRYPTION-GPG.md`
- `docs/PHASE10-IMAGES-BACKUP.md`
- `docs/PHASE10-RETENTION-AND-ALERTING.md`
- `docs/PHASE10-RESTORE-RUNBOOK.md`

## فاز ۱۱ — سرویس‌های خارجی روی IP ایرانی

**هدف:** پرداخت و پیامک واقعی کار کند.

کارها:
1. درگاه‌ها: Callback URL، IP مجاز، Merchant ID. برای Zarinpal حالت `production` فقط پس از تأیید من.
2. تست Sandbox Zarinpal و Sepehr از VPS.
3. SMS.ir: ارسال OTP واقعی (هزینه دارد؛ قبلش از من تأیید بگیر).
4. Neshan: کلید و دامنه مجاز.
5. رفتار سامانه در قطع اینترنت بین‌الملل: هر سرویس خارجی را فهرست کن (Google Drive، Atlas، ...). برای هر کدام اثر قطع و رفتار برنامه را بنویس.

**دروازه خروج:** یک پرداخت کم‌مبلغ واقعی و یک OTP واقعی موفق. جدول اثر قطع اینترنت کامل است.

## فاز ۱۲ — امنیت و کارایی نهایی

کارها:
1. اسکن امنیتی: `npm audit`، Trivy، تست سرآیندها، تست TLS (SSL Labs یا `testssl.sh`)، بررسی پورت‌های باز با `nmap`.
2. بازبینی Secretها: هیچ Secret در Git History (اسکن کامل با `gitleaks`، نه Clone سطحی).
3. تست بار نهایی و سنجش زمان پاسخ.
4. فهرست مواد: سیاست Backup، Runbook (Restart، Rollback، Restore، تمدید SSL، چرخش Secret).

**دروازه خروج:** هیچ یافته High باز نیست. Runbook کامل است.

## فاز ۱۳ — تمرین کامل (Staging)

**هدف:** Cutover را قبل از واقعی‌شدن تمرین کن.

کارها:
1. روی VPS با دامنه آزمایشی: Restore کپی تازه دیتابیس، Migration تصاویر، Warm-up، Cron.
2. فهرست بازبینی کامل: ثبت‌نام، ورود، جستجو، سبد، کد تخفیف، پرداخت، سفارش، Dashboard، آپلود تصویر، اعلان، Cron.
3. زمان هر مرحله Cutover را اندازه بگیر.
4. Rollback را تمرین کن.

**دروازه خروج:** فهرست بازبینی ۱۰۰٪ سبز. زمان Cutover مشخص است.

## فاز ۱۴ — Cutover

کارها (هر مرحله با تأیید من):
1. TTL دامنه را کم کن (۲۴ ساعت قبل).
2. اعلام تعمیر کوتاه. نوشتن روی Vercel متوقف شود.
3. Dump نهایی، Restore روی VPS، مقایسه شمارش‌ها.
4. Warm-up، سپس تست دود.
5. تغییر DNS.
6. تست پرداخت واقعی کم‌مبلغ.
7. نگه‌داشتن Vercel و دیتابیس قدیمی (فقط‌خواندنی) برای Rollback، حداقل ۷ روز.

**شرط Rollback:** اگر پرداخت یا Login خراب شد، DNS را برگردان. همین حالا شرط را دقیق بنویس.

## فاز ۱۵ — بعد از Cutover

کارها:
1. ۷ روز مراقبت: لاگ، خطا، Backup روزانه، دیسک.
2. گزارش روزانه کوتاه.
3. پس از تأیید من: پاک‌سازی Vercel و Cloudinary، حذف `vercel.json` و `scripts/vercel-env-sync.sh`.
4. `CLAUDE.md` را نهایی کن (Deployment Notes، Runbook، Backup).
5. فقط با دستور صریح من: `docker-migration` را در `main` ادغام کن.

---

## شروع

1. `CLAUDE.md` را بخوان. وضعیت Branchها را بررسی کن.
2. سؤال‌های بخش ۴ را یک‌جا از من بپرس.
3. فاز ۱ را شروع کن.

> **10.3.2:** Broker در محیط ایزوله با Docker/systemd/MongoDB واقعی اعتبارسنجی شد (`docs/PHASE10.3.2-ISOLATED-VALIDATION.md`)؛ هنوز **بدون مجوز نصب**. پیش از هر نصب: بازبینی مستقل، تمرین روی VM هم‌نسخه با VPS (Ubuntu 22.04/systemd 249) و تأیید صریح مالک.

# Phase 10 — مرجع متغیرهای Backup (تولیدشده از `scripts/backup/config-schema.tsv`)

> این فایل را دستی ویرایش نکن. با `bash scripts/backup/backupctl.sh schema --markdown` بازتولید می‌شود و تست آن را با کد مقایسه می‌کند.

| متغیر | نوع | الزام | پیش‌فرض | گروه | کاربرد | نکته امنیتی |
|---|---|---|---|---|---|---|
| `BACKUP_ENVIRONMENT` | `enum:production,staging` | Required | — | general | محیط هدف. فقط production یا staging. | تعیین‌کننده ایزولاسیون محیط‌ها؛ با کانتینر Mongo تطبیق داده می‌شود. |
| `BACKUP_BASE_DIR` | `abspath` | Optional | `/opt/storefront/backups` | general | مسیر مطلق Backup محلی (فقط برای کاربر سرویس). | باید خصوصی (0700) و مالک کاربر سرویس باشد. |
| `MIN_FREE_KB` | `int:1:9223372036854775807` | Optional | `1048576` | general | حداقل فضای آزاد (KB). کمتر از آن Backup متوقف می‌شود. | کنترل پر شدن دیسک. |
| `BACKUP_WARN_FREE_KB` | `int:1:9223372036854775807` | Optional | `3145728` | general | آستانه هشدار فضای آزاد (KB). نباید از MIN_FREE_KB کمتر باشد. | هشدار زودهنگام. |
| `BACKUP_MAX_TEMP_BYTES` | `int:1:9223372036854775807` | Optional | `10737418240` | general | سقف مجموع حجم Backupهای محلی که هنوز SUCCESS نشده‌اند (صف). | از پرشدن دیسک با صف Retry جلوگیری می‌کند. |
| `BACKUP_LOG_LEVEL` | `enum:error,warn,info,debug` | Optional | `info` | general | سطح جزئیات Log. | Secret هرگز چاپ نمی‌شود، در هر سطح. |
| `BACKUP_DOCKER_MODE` | `enum:broker,direct` | Optional | `broker` | general | روش دسترسی به Docker: broker=فقط از طریق Broker محدود (بدون عضویت در گروه docker)؛ direct=Docker مستقیم (فقط ماشین بازیابی/اپراتور). | سرویس‌های Systemd باید broker باشند؛ restore/stats همیشه مستقیم کار می‌کنند. |
| `BACKUP_BROKER_SOCKET` | `abspath` | Optional | — | general | مسیر Socket بروکر. اگر خالی باشد: /run/storefront-backup-broker-<env>.sock | فقط مسیر؛ دسترسی را Unit سیستمی (mode 0600 برای کاربر سرویس) تعیین می‌کند. |
| `BACKUP_ALERT_HOOK` | `abspath` | Optional | `/opt/storefront/alert-hook.sh` | alert | مسیر Hook هشدار. اگر فایل نباشد، هشدار فقط در Log ثبت می‌شود. | باید مالک root و غیرقابل‌نوشتن برای دیگران باشد. |
| `BACKUP_ALERT_COOLDOWN_MINUTES` | `int:0:10080` | Optional | `360` | alert | حداقل فاصله ارسال هشدار تکراری برای یک موضوع. | از ارسال پیامک تکراری (هزینه) جلوگیری می‌کند. |
| `BACKUP_DUMP_TIMEOUT_SECONDS` | `int:60:172800` | Optional | `21600` | general | سقف زمان اجرای Dump و رمزنگاری (ثانیه). | از گیرکردن Job و قفل جلوگیری می‌کند. |
| `MONGO_CONTAINER` | `name` | Required | — | mongo | نام کانتینر MongoDB همین محیط. | Production نام staging نمی‌پذیرد و برعکس. |
| `MONGO_HOSTS` | `hostlist` | Optional | `127.0.0.1:27017` | mongo | اعضای Replica Set (host:port,...) از دید داخل کانتینر. | فقط اعتبارسنجی قالب. |
| `MONGO_RS` | `rsname` | Optional | `rs0` | mongo | نام Replica Set. | فقط اعتبارسنجی قالب. |
| `BACKUP_GPG_FINGERPRINT` | `fpr` | Required | — | mongo | Fingerprint کامل ۴۰ رقمی کلید عمومی (Trust Anchor). | کنترل امنیتی؛ فقط از EnvironmentFile مورداعتماد. |
| `GNUPGHOME` | `abspath` | Required | — | mongo | مسیر Keyring حاوی کلید عمومی (بدون کلید خصوصی). | وجود کلید خصوصی موجب توقف می‌شود. |
| `BACKUP_SECRETS_FILE` | `abspath` | Optional | — | mongo | فایل Credential دیتابیس (MONGO_BACKUP_USER/PASSWORD). اگر خالی باشد از Credential سیستمی backup-secrets استفاده می‌شود. | Secret است؛ مقدار آن در این فایل نیست، فقط مسیر. |
| `RCLONE_CONFIG` | `abspath` | Required | — | remote | مسیر فایل rclone.conf (Credentialهای مقصدها). | فایل Secret؛ نباید برای group/other قابل‌خواندن باشد. |
| `PARSPACK_REMOTE` | `rsname` | Required | — | remote | نام Remote ParsPack (S3-compatible) در rclone.conf. | فقط نام. |
| `PARSPACK_BUCKET` | `name` | Required | — | remote | نام Bucket خصوصی ParsPack. | فقط نام. |
| `PARSPACK_PREFIX` | `prefix` | Optional | `storefront-backups` | remote | Prefix مسیر Artifactها در Bucket. | بدون ..؛ محیط به مسیر اضافه می‌شود. |
| `PARSPACK_MAX_REQUESTS_PER_MINUTE` | `int:1:300` | Optional | `120` | remote | سقف درخواست در دقیقه به ParsPack. سقف مستند آن ۳۰۰ است. | بیش از ۳۰۰ رد می‌شود. |
| `GDRIVE_REMOTE` | `rsname` | Required | — | remote | نام Remote گوگل درایو در rclone.conf. | باید با PARSPACK_REMOTE فرق کند. |
| `GDRIVE_ROOT_FOLDER_ID` | `gdriveid` | Required | — | remote | شناسه پوشه ریشه در Google Drive. | شناسه پوشه است، Secret نیست. |
| `GDRIVE_PREFIX` | `prefix` | Optional | `storefront-backups` | remote | Prefix مسیر Artifactها داخل پوشه ریشه. | بدون .. |
| `BACKUP_REMOTE_VERIFY_MODE` | `enum:auto,download,hash` | Optional | `auto` | remote | روش Verify: auto=هش سمت مقصد اگر SHA-256 معتبر بدهد وگرنه دانلود؛ download=همیشه دانلود؛ hash=فقط هش مقصد. | download قابل‌اتکاترین حالت است. |
| `BACKUP_UPLOAD_TIMEOUT_SECONDS` | `int:30:86400` | Optional | `3600` | remote | Timeout هر عملیات انتقال. | از گیرکردن Job جلوگیری می‌کند. |
| `BACKUP_UPLOAD_CONCURRENCY` | `int:1:4` | Optional | `1` | remote | تعداد انتقال هم‌زمان در هر فراخوانی rclone. | با سقف درخواست ParsPack سازگار نگه داشته شود. |
| `BACKUP_RETRY_MAX_ATTEMPTS` | `int:1:20` | Optional | `5` | retry | سقف تعداد تلاش برای هر مقصد. | پس از آن رکورد EXHAUSTED و هشدار می‌شود. |
| `BACKUP_RETRY_BASE_SECONDS` | `int:10:86400` | Optional | `300` | retry | تأخیر پایه Backoff نمایی. | — |
| `BACKUP_RETRY_MAX_SECONDS` | `int:10:604800` | Optional | `21600` | retry | سقف تأخیر بین دو تلاش. نباید از پایه کمتر باشد. | — |
| `BACKUP_RETRY_MAX_AGE_HOURS` | `int:1:720` | Optional | `72` | retry | حداکثر عمر یک رکورد Retry. | — |
| `BACKUP_QUEUE_MAX_ENTRIES` | `int:1:1000` | Optional | `50` | retry | سقف تعداد رکوردهای فعال صف Retry. | با رسیدن به سقف Backup جدید متوقف و هشدار داده می‌شود. |
| `BACKUP_ALERT_PARTIAL_MINUTES` | `int:1:100000` | Optional | `120` | alert | اگر Backup بیش از این مدت PARTIAL/PENDING بماند هشدار می‌دهد. | — |
| `BACKUP_ALERT_MISSING_HOURS` | `int:1:10000` | Optional | `26` | alert | اگر Backup SUCCESS جدیدتر از این مدت نباشد هشدار می‌دهد. | — |
| `BACKUP_ALERT_DISK_PERCENT` | `int:1:99` | Optional | `85` | alert | آستانه هشدار درصد مصرف دیسک. | — |
| `BACKUP_CONFIG_ENABLED` | `bool` | Optional | `0` | config | فعال‌سازی Backup تنظیمات (Allowlist داخل کد). | فایل‌های Secret فقط رمزنگاری‌شده در آرشیو می‌روند. |
| `BACKUP_CONFIG_SEALED_DIR` | `abspath` | Optional | — | config | پوشه بسته رمزشده تنظیمات که سرویس جدای config-seal می‌سازد. | سرویس Backup فقط متن رمزشده را می‌بیند؛ فایل Secret خام را نمی‌خواند. |
| `BACKUP_IMAGES_ENABLED` | `bool` | Optional | `0` | images | فعال‌سازی آرشیو تصاویر روی ParsPack Cloud و Google Drive. | هرگز چیزی را از آرشیو حذف نمی‌کند. |
| `IMAGE_SOURCE_BASE_URL` | `urlhttps` | Optional | — | images | Base URL HTTPS تصاویر (مثلا آدرس media). | بدون Credential داخل URL. |
| `IMAGE_DB_NAME` | `name` | Optional | — | images | نام دیتابیس برنامه برای ساخت Manifest ارجاعات تصویر. | فقط خواندن. |
| `IMAGE_ARCHIVE_ROOT` | `prefix` | Optional | `storefront-images-archive` | images | ریشه آرشیو تصاویر (Drive: داخل GDRIVE_ROOT_FOLDER_ID؛ ParsPack: داخل PARSPACK_PREFIX). | آرشیو Append-only است. |
| `IMAGE_MAX_CONCURRENCY` | `int:1:8` | Optional | `2` | images | تعداد دانلود هم‌زمان تصاویر. | — |
| `IMAGE_MAX_BYTES` | `int:1:1073741824` | Optional | `10485760` | images | سقف اندازه هر تصویر (بایت). | فایل بزرگ‌تر رد و در صف Retry/گزارش می‌ماند. |
| `IMAGE_DOWNLOAD_TIMEOUT_SECONDS` | `int:5:600` | Optional | `60` | images | Timeout دانلود هر تصویر. | — |
| `BACKUP_RETENTION_ENABLED` | `bool` | Optional | `0` | retention | فعال‌سازی حذف Retention. پیش‌فرض خاموش. | حذف فقط با --apply، این Enable و اثبات Restore موفق. |
| `BACKUP_RETENTION_DAILY` | `int:1:365` | Optional | `7` | retention | تعداد نسخه روزانه. | — |
| `BACKUP_RETENTION_WEEKLY` | `int:0:520` | Optional | `4` | retention | تعداد نسخه هفتگی. | — |
| `BACKUP_RETENTION_MONTHLY` | `int:0:240` | Optional | `3` | retention | تعداد نسخه ماهانه. | — |
| `BACKUP_IMAGES_RETENTION_GRACE_DAYS` | `int:7:3650` | Optional | `90` | retention | حداقل سن فایل آرشیو تصویر بدون ارجاع برای واجد شرایط شدن حذف. | فقط با Retention فعال و --apply. |
| `BACKUP_RESTORE_GNUPGHOME` | `abspath` | Optional | — | restore | Keyring جدا با کلید بازیابی (فقط روی ماشین بازیابی). | نباید برابر GNUPGHOME باشد. |
| `BACKUP_RESTORE_CONTAINER` | `name` | Optional | — | restore | نام کانتینر MongoDB ایزوله برای Restore (باید با restore- شروع شود). | در کد با Guard مقابل Production/Staging بررسی می‌شود. |

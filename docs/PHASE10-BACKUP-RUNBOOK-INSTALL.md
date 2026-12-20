# Phase 10.2 — راهنمای نصب `backupctl` (برای اجرای دستی مالک؛ هیچ‌چیز خودکار نصب نمی‌شود)

> این راهنما فقط توضیح می‌دهد. هر گام نیازمند تأیید جداگانه مالک است: نصب پکیج، تغییر EnvironmentFile، وارد کردن کلید، Credential واقعی، فعال‌سازی Timer، Backup/Upload/Restore/Retention واقعی.

1. نصب ابزار: `rclone` (نسخه تست‌شده 1.68.x) و `gnupg`؛ دو کاربر `storefront-backup-staging` و `storefront-backup-production` (بدون Shell، **بدون** گروه `docker` و بدون sudo؛ هرکدام فقط به فایل‌ها و مسیرهای محیط خودش دسترسی دارد). دسترسی به Docker فقط از طریق Broker محدود: `docs/PHASE10-DOCKER-ACCESS-BROKER.md` (نصب `broker/` و `shim/` کنار ابزار، و Unitهای `storefront-backup-broker-<env>.socket` و `storefront-backup-broker-<env>.service` با `Accept=no`). **نصب Broker فقط پس از بازبینی امنیتی مستقل و تأیید مالک.**
2. کپی `scripts/backup/` به `/opt/storefront/backup-tools/` (مالک root، بدون نوشتن برای دیگران).
3. تولید الگوها: `bash backupctl.sh setup --output-dir /root/backup-templates` ← مقادیر `CHANGE_ME` را پر کن ← `backup.env` و `backup-<env>.env` را با مالک root و mode 0640 در `/etc/storefront/staging/` یا `/etc/storefront/production/` بگذار؛ هر دایرکتوری فقط برای گروه همان محیط قابل خواندن باشد.
4. Credentialها (بدون Git/گزارش): `/etc/storefront/credentials/backup-mongo-<env>.env` (root، 0600) و دو فایل مستقل `rclone.conf` در دایرکتوری هر محیط (مالک همان کاربر سرویس، 0600). فقط کلید **عمومی** GPG روی Keyring سرویس (`GNUPGHOME`، mode 0700).
5. اعتبارسنجی: `sudo -u storefront-backup-staging backupctl.sh --env staging preflight` (بدون Dump/Upload).
6. نصب Unitها از `deploy/systemd/` و `systemctl daemon-reload` فقط پس از تأیید؛ ابتدا Staging. Timerهای موجود را تغییر نده.
7. اولین اجرای دستی Staging: `backupctl.sh --env staging run`؛ سپس `status`، `verify --remote`.
8. تمرین Restore روی ماشین/Container ایزوله (برچسب `com.storefront.restore-target=isolated`، بدون Port منتشرشده، Volume/Network جدا): `stats` برای Baseline از Staging زنده، سپس `restore --backup-id ID --from gdrive --baseline F --report R`.
9. فقط پس از PASS کامل: `retention --register-proof R` روی VPS، بررسی `retention --dry-run`، سپس تصمیم مالک برای `BACKUP_RETENTION_ENABLED=1` و `retention --apply`.

محدودیت‌های شناخته‌شده: هر کاربر سرویس باید فقط فایل‌های Allowlist محیط خودش را بتواند بخواند (در غیر این صورت Backup تنظیمات Fail می‌شود)؛ Credential سیستمی (`LoadCredential`) روی این VPS آزموده نشده است.


## Phase 10.3.4 — هویت‌های جداگانه
- Staging: کاربر/گروه `storefront-backup-staging`، تنظیمات `/etc/storefront/staging/`، مسیر Backup `/opt/storefront-staging/backups`.
- Production: کاربر/گروه `storefront-backup-production`، تنظیمات `/etc/storefront/production/`، مسیر Backup `/opt/storefront/backups`.
- `rclone.conf` و Credential MongoDB برای هر محیط مستقل‌اند. EnvironmentFileها root-owned و mode 0640 با group همان محیط هستند؛ rclone.conf مالک همان سرویس و mode 0600 است.
- Broker از `Accept=no` و سرویس پایدار استفاده می‌کند؛ چهار Worker هم‌زمان، Token Bucket داخلی و Backlog محدود دارد. Trigger Limit systemd غیرفعال نمی‌شود.
- هیچ‌یک از دستورات این Runbook در Phase 10.3.4 روی VPS اجرا نشده‌اند. نصب و فعال‌سازی همچنان نیازمند تأیید جداگانه مالک است.

# Runbook — MongoDB روی VPS (Phase 6)

> فقط محیط **غیر Production**. هیچ سرویسی به این Mongo وصل نیست.
> `mongod` قدیمی روی میزبان (`127.0.0.1:27017`) برای پروژه دیگر است. به آن دست نزن.
> رمزها را هرگز در چت، Git یا گزارش ننویس.

## ۰. پیش‌نیاز
- مخزن در `/opt/storefront/repo` و روی Branch `docker-migration` (`git pull --ff-only`).
- Docker Hub مسدود است. از Mirror آروان استفاده کن: `docker.arvancloud.ir/library/`.

## ۱. آماده‌سازی فایل‌ها (امن، قابل تکرار)
```bash
cd /opt/storefront/repo
sudo bash scripts/vps/mongo-setup.sh --registry docker.arvancloud.ir/library/
```
- Keyfile، رمزها و `mongo.compose.env` ساخته می‌شوند. هیچ رمزی چاپ نمی‌شود.
- اندازه Cache از RAM واقعی و `mongod` میزبان محاسبه می‌شود. **گزارش آن را برای من بفرست** (فقط اعداد، نه رمز).
- اگر پیام `WARNING: only … MiB are left` آمد، تصمیم با شماست: محدود کردن `mongod` میزبان، آزاد کردن RAM یا افزودن RAM.

## ۲. دریافت Image و پین کردن Digest
```bash
docker pull "$(sed -n 's/^MONGO_IMAGE=//p' /opt/storefront/mongo.compose.env)"
sudo bash scripts/vps/mongo-setup.sh --pin-digest
```

## ۳. بالا آوردن Mongo و Bootstrap
```bash
docker compose -f docker-compose.mongo.yml --env-file /opt/storefront/mongo.compose.env up -d
sudo bash scripts/vps/mongo-bootstrap.sh
```
- Replica Set `rs0`، کاربر Root، نقش حداقلی برنامه و کاربر Backup ساخته می‌شوند.
- دوباره اجرا کردن امن است (رمزها و نقش‌ها هم‌گام می‌شوند).

## ۴. تأیید (گزارش را برای من بفرست)
```bash
sudo bash scripts/vps/mongo-verify.sh                 # بدون اختلال
sudo bash scripts/vps/mongo-verify.sh --persistence   # فقط کانتینر Mongo را Restart می‌کند
```
- پورت‌ها، شبکه داخلی، مجوز فایل‌ها، Cache واقعی، Auth، Transaction و Rollback بررسی می‌شوند.
- Reboot کامل VPS یا Restart خود Docker انجام **نمی‌شود** (برنامه Production هم Restart می‌شود). در پنجره تعمیر جدا انجام بده:
  بعد از Reboot باید `docker inspect -f '{{.State.Health.Status}}' storefront-mongo` برابر `healthy` شود.

## ۵. تمرین Migration/Restore (فقط داده مصنوعی)
```bash
sudo REHEARSAL=1 SEED=1 NEGATIVE_TEST=1 bash scripts/mongo/rehearse.sh
```
- از Atlas یا Production Dump نمی‌گیرد. Atlas و SRV رد می‌شوند. نام DB باید `*_rehearsal_src` و `*_rehearsal_dst` باشد.
- خروجی: تعداد اسناد هر Collection، Indexها، نمونه‌ها، چک‌سام کامل و تست منفی.

## ۶. رشته اتصال برنامه (برای فاز ۹، الان وصل نکن)
```
mongodb://storefront_app:<MONGO_APP_PASSWORD>@mongo:27017/carpet?replicaSet=rs0&authSource=admin
```
- رمز را از `/opt/storefront/secrets/mongo.secrets.env` بخوان. در `.env.production` با Permission `600` بگذار.
- در Production متغیر `REQUIRE_MONGO_TRANSACTIONS=1` را تنظیم کن (هیچ بازگشت به حالت بدون Transaction).

# رسانه روی VPS — فعال‌سازی و Restore

## فعال‌سازی Production (هر مرحله با تأیید مالک؛ روی VPS تست نشده)
1. DNS: رکورد `media.saghatchi.ir` به IP سرور.
2. در `/opt/storefront/edge.env`: `MEDIA_DOMAIN=media.saghatchi.ir`. سپس `edge.sh mode production`.
3. Certificate با `certbot certonly --webroot`، دوباره `edge.sh mode production`، و Recreate کردن Nginx.
4. در `.env.production`: `MEDIA_PUBLIC_BASE_URL` و `NEXT_PUBLIC_MEDIA_BASE_URL`؛ خطوط `FTP_*` و `MEDIA_DRIVER` حذف شوند.
5. `scripts/vps/update.sh`. سپس تست آپلود و حذف.
6. Timer: `storefront-media-purge.timer` را نصب و فعال کنید.

Image جدید بدون `MEDIA_PUBLIC_BASE_URL` سالم بالا نمی‌آید و Deploy به Image قبلی برمی‌گردد.

## Restore
1. `backupctl.sh --env production images-restore --from parspack --target /opt/storefront/restore-media` (با کاربر غیر Root؛ پوشه خالی).
2. نتیجه باید `PASS` باشد. `INCOMPLETE` یعنی فهرست کمبودها را بررسی کنید.
3. فایل‌ها را به `/opt/storefront/media/public` کپی و مالک را `1001:1001` کنید.

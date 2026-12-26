@AGENTS.md

# CLAUDE.md — فرش سقطچی (فروشگاه اینترنتی تخصصی فرش)

> این فایل مرجع اصلی پروژه است. اگر Chat جدید باز شد یا Context قبلی
> از دست رفت، فقط با خواندن این فایل و README.md باید بتوانی ادامه
> بدهی. هر تصمیم معماری مهم باید همین‌جا ثبت شود، نه فقط در چت.
>
> این فایل یک "State Snapshot" است، نه یک Changelog تاریخی — هر بخش
> باید وضعیت *فعلی* را نشان دهد، نه ترتیب زمانی کاری که انجام شده.

---

## 1. Project Overview

فروشگاه اینترنتی تخصصی محصولات فرش برای بازار ایران (RTL، فارسی).
یک پلتفرم کامل شامل Storefront + Dashboard مدیریتی با مدیریت محصول/
Variant/موجودی/سفارش/پرداخت/تخفیف. Full specification در پرامپت اصلی
کاربر (Master Prompt) آمده؛ همه تصمیمات باید با آن سازگار باشند.

قوانین کلیدی:
- **Dashboard First:** تا تکمیل کامل Dashboard، Storefront شروع نمی‌شود.
- Mock Data در UI مجاز است ولی باید واضحاً مشخص باشد و هرگز به‌جای
  Backend واقعی معرفی نشود.
- Git Workflow فعلی: بخش ۱۱ را ببینید (سیاست تغییر کرده).

## 2. Current Status

**قانون Branch (2026-12-24):** همه کارها فقط روی `docker-migration`؛ `main` منجمد است و Vercel کنار گذاشته شده (بخش ۱۱). هر متن قدیمی‌تر درباره کار روی `main` یا Vercel منسوخ است.

---

**دکمه «پنل مدیریت» در حساب من، FIX-028 (دور ۱۱، 2026-12-26). NOT VERIFIED: نصب روی VPS و PWA روی گوشی واقعی.**

- در `/account` زیر کارت پروفایل، فقط برای نقش‌هایی که `DASHBOARD_READ` دارند (کارمند، مدیر، مدیر کل). دلیل: در PWA نوار آدرس نیست. مرز امنیتی همان `dashboard/layout.tsx` است؛ دکمه فقط میان‌بر است.
- **محدودیت (NEW-15، از قبل بود):** نقش داخل کوکی ورود هم هست و `src/proxy.ts` آن را می‌خواند. کسی که تازه از مشتری به کارمند یا مدیر تغییر کرده، تا خروج و ورود دوباره از `/dashboard` به صفحه اصلی برمی‌گردد.

---

**پیشنهاد فروشنده، FIX-027 (دور ۱۰، 2026-12-26). روی VPS نصب شد: `d365951`.**

- پنل: `/dashboard/seller-picks` (گروه «کالا»). دیدن با `PRODUCTS_READ`، تغییر با `PRODUCTS_UPDATE`. افزودن با جستجو، ترتیب با دکمه بالا و پایین؛ محصول تازه اول فهرست می‌آید.
- سایت: کروسل صفحه اصلی بین «شگفت‌انگیزها» و «پرفروش‌ترین‌ها» (۸ محصول) و صفحه `/seller-picks` (همه، هر صفحه ۱۲). فهرست خالی = کروسل پنهان.
- مدل جدا `SellerPick` (`{product}` یکتا، `sortOrder`)؛ خود `Product` عوض نشده است. **ترتیب فقط از پنل همین بخش می‌آید**، نه از «اولویت نمایش» محصول.
- محصول منتشرنشده یا بدون تصویر در فهرست پنل با دلیل می‌ماند ولی در سایت دیده نمی‌شود. حذف از فهرست، محصول را حذف نمی‌کند.
- کد: `src/lib/seller-picks/store.ts`. تست: `seller-picks.itest.ts`.

---

**پیش‌نمایش mesh gradient تصاویر، FIX-026 (دور ۹، 2026-12-26). روی VPS نصب شد: `d365951`.**

- تا رسیدن تصویر اصلی، گرادیان محوی از رنگ‌های خودِ همان تصویر دیده می‌شود و بعد نرم جایش را به تصویر می‌دهد.
- `buildMeshPreview` (`src/lib/media/mesh-preview.ts`) هنگام آپلود روی سرور یک Data URL کوچک (حدود ۴۰۰ نویسه) می‌سازد؛ کنار آدرس تصویر ذخیره و همراه HTML فرستاده می‌شود.
- فیلد اختیاری تازه: `Product.images[].blurDataUrl` و `Review.images[].blurDataUrl` (پیش‌فرض `null`؛ Migration لازم نیست). اسلایدر، دسته و برند همان `imageBlurDataUrl` قبلی را دارند. پیش‌نمایش نظر فقط روی سرور از فایل ذخیره‌شده ساخته می‌شود، نه از ورودی مرورگر.
- **قانون:** تصویر آپلودی در Storefront با `MeshImage` (`mesh-image.tsx`) نمایش داده می‌شود، نه `next/image` خام.
- **محدودیت:** تصویری که قبل از این نسخه آپلود شده پیش‌نمایش تازه ندارد تا دوباره آپلود شود. تصویر اعلان و «درباره ما» پیش‌نمایش ندارد.
- تست: `mesh-preview.test.ts`، `image-preview.itest.ts`، `uploads/__tests__/route.test.ts`.

---

**موجودی هنگام ذخیره فرم محصول، FIX-025 (دور ۸، 2026-12-26). روی VPS نصب شد: `460af9c` (خروجی سرور: `deploy: OK`، Warm-up سالم).**

- ذخیره فرم باز محصول دیگر فروش یا لغوِ انجام‌شده در این فاصله را پاک نمی‌کند (NEW-13). فرم `initialStock` (موجودی لحظه باز شدن) را می‌فرستد و سرور تصمیم می‌گیرد (`src/lib/products/variant-stock.ts`): عدد دست‌نخورده = موجودی فعلی انبار می‌ماند؛ عدد تازه و انبار بی‌تغییر = عدد مدیر؛ هر دو عوض شده = `409`، هیچ چیز ذخیره نمی‌شود و `errors` عدد فعلی هر اندازه را با شناسه‌اش برمی‌گرداند تا فرم نشان دهد.
- خواندن و نوشتن محصول در `PATCH /api/v1/products/[id]` در یک Transaction است، پس فروش هم‌زمان با ذخیره هم گم نمی‌شود.
- **قانون:** هر فرم یا کد تازه‌ای که موجودی را با عدد مطلق می‌نویسد باید `initialStock` بفرستد؛ درخواست بدون آن عدد ارسالی را می‌نویسد.
- تست: `product-stock-edit.itest.ts`، `variant-stock.test.ts`.

---

**آمار محصولات در پنل، FIX-024 (دور ۷، 2026-12-25). روی VPS نصب شد: `04df1ad` (خروجی سرور: `deploy: OK`، Warm-up سالم).**

- صفحه `/dashboard/product-stats` (`DASHBOARD_READ`): بازدید، علاقه‌مندی، افزودن به سبد، خرید و موجودی برای هر محصول و هر اندازه در ۷، ۱۴ یا ۳۰ روز (به وقت تهران)، و دو فهرست آماده «زیاد دیده شده ولی کم خریده شده» و «پرطرفدار ولی ناموجود» (شرط‌ها: `insights.ts`). کد: `src/lib/product-stats/`.
- **قانون (تصمیم مالک):** فقط عدد روزانه ذخیره می‌شود، نه این‌که چه کسی دیده. مدیر، کارمند و خزنده شمرده نمی‌شوند. عدد ساختگی یا تخمینی ممنوع است.
- مدل `ProductDailyStat` (`{product, variant, day}` یکتا؛ `variant: null` = خود محصول). `views` در ردیف اندازه یعنی «انتخاب همان اندازه» و به بازدید محصول اضافه نمی‌شود. افزودن به سبد یعنی دفعات، نه تعداد کالا.
- بازدید، انتخاب و علاقه‌مندی را مرورگر به `POST /api/v1/products/activity` می‌فرستد (عمومی؛ هر مرورگر برای هر کالا روزی یک بار، `src/lib/storefront/product-activity.ts`). سبد در خود `cart/items` ثبت می‌شود و شکست آمار جلوی سبد را نمی‌گیرد.
- خرید از `Order` و `Payment` خوانده می‌شود: سفارش پرداخت‌شده و لغو یا مرجوع‌نشده، یک بار در روز اولین پرداخت؛ واحد = تعداد کالا. پرداخت Sandbox هم شمرده می‌شود.
- **محدودیت:** بازدید و سبد گذشته ندارند. علاقه‌مندی قبل از نصب فقط برای کل محصول است. مسیر ثبت عمومی است و کسی می‌تواند عمداً عدد را بالا ببرد.
- تست: `product-stats.itest.ts`، `product-stats.test.ts`، `product-activity.test.ts`.

---

**اعلان «دوباره موجود شد» و دکمه «موجود شد خبرم کن»، FIX-023 (دور ۶، 2026-12-25). روی VPS نصب شد: `04df1ad` (خروجی سرور: `deploy: OK`، Warm-up سالم).**

- **قانون (تصمیم مالک):** وقتی اندازه‌ای از ناموجود به موجود برسد، اعلان داخل سایت با لینک صفحه محصول ساخته می‌شود. پیامک ندارد.
- **گیرنده‌ها:** کسی که محصول در علاقه‌مندی‌هایش است (همه اندازه‌های تازه موجود) و کسی که دکمه را زده (فقط همان اندازه). هر نفر یک اعلان. برای علاقه‌مندی، همان اندازه‌ها در یک روز (تهران) دوباره خبر داده نمی‌شوند.
- مدل `StockAlert` (`{user, product, variantId}` یکتا): یک‌بارمصرف؛ فقط بعد از ساخت موفق اعلان پاک می‌شود. `POST|DELETE /api/v1/stock-alerts` ورود لازم دارد؛ مهمان به صفحه ورود می‌رود. اندازه ناموجود حالا در صفحه محصول قابل انتخاب است.
- **کجا صدا زده می‌شود:** ویرایش محصول (`announceBackInStock`) و لغو یا مرجوعی سفارش (`announceReturnedStock`)، هر دو در `src/lib/notifications/back-in-stock.ts`. **هر کد تازه‌ای که موجودی را بالا می‌برد** باید یکی از این دو را بعد از نوشتن صدا بزند. برگشت موجودیِ ساخت ناموفق سفارش عمداً اعلان ندارد. اندازه تازه‌ساخته «دوباره موجود» حساب نمی‌شود.
- تست: `back-in-stock.itest.ts`، `back-in-stock.test.ts`.

---

**نمودار قیمت واقعی و دو اصلاح لازم آن (دور ۴، 2026-12-25). روی VPS نصب شد: `6aed594` (خروجی سرور: `deploy: OK`، Warm-up سالم).**

- **FIX-019:** ذخیره محصول در پنل دیگر شناسه اندازه‌ها را عوض نمی‌کند (`src/lib/products/keep-variant-ids.ts`). شگفت‌انگیز، سبد و برگشت موجودی به همین شناسه وصل‌اند. **محدودیت:** پیوندهایی که قبلاً قطع شده‌اند خودکار درست نمی‌شوند.
- **FIX-021:** صفحه محصول قیمت شگفت‌انگیز زنده را نشان می‌دهد (`computeLivePrice`، همان قانون سبد) و با همان اندازه باز می‌شود، اگر موجود باشد.
- **FIX-022 (تصمیم مالک):** نمودار قیمت هرگز پنهان نمی‌شود و از قیمت روز شروع ثبت، با خط صاف، شروع می‌شود. هر اندازه نمودار خودش را دارد و مبلغی را نشان می‌دهد که مشتری واقعاً می‌پردازد. اگر خواندن تاریخچه شکست بخورد، کارت پیام می‌دهد، نه عدد.
- مدل `PriceHistory` (یک سند برای هر Variant، `_id` = شناسه Variant): `points` فقط تغییرها، `syncedAt` مرز گذشته قطعی. کد: `src/lib/price-history/`. Migration لازم نیست؛ اندازه بدون سند در اولین بازدید یا اولین ویرایش شروع می‌شود.
- **قانون:** هر کد تازه‌ای که قیمت محصول یا شگفت‌انگیز را عوض می‌کند باید **قبل از** نوشتن `closePriceHistory(productId)` را صدا بزند، وگرنه گذشته با قیمت تازه حساب می‌شود.
- تست: `product-variant-ids.itest.ts`، `product-detail-price.itest.ts`، `price-history.itest.ts`، `price-history/derive.test.ts`.

---

**علاقه‌مندی بدون ورود، FIX-020 (دور ۵، 2026-12-25). روی VPS نصب شد: `6aed594` (خروجی سرور: `deploy: OK`، Warm-up سالم).**

- **قانون (تصمیم مالک):** مهمان هم محصول به علاقه‌مندی‌ها اضافه می‌کند. فهرست او در `localStorage` همان دستگاه است (`src/lib/storefront/guest-favorites.ts`، حداکثر ۱۰۰ محصول؛ قدیمی‌ترین حذف می‌شود) و `/favorites` بدون ورود باز می‌شود.
- **بعد از ورود:** `POST /api/v1/favorites/merge` فقط محصول‌هایی را اضافه می‌کند که در حساب نیستند (`merge-favorites.ts`؛ محصول منتشرنشده رد می‌شود). شکست ادغام جلوی ورود را نمی‌گیرد: فهرست روی دستگاه می‌ماند و باز کردن `/favorites` دوباره تلاش می‌کند.
- `GET /api/v1/favorites/cards?ids=` عمومی است و فقط محصول منتشرشده را برمی‌گرداند.
- تست: `guest-favorites.test.ts`، `merge-favorites.itest.ts`، `e2e/tests/purchase.spec.ts`.

---

**کد تخفیف و کد دعوت، دور ۳ (2026-12-25). روی VPS نصب شد: `b459afa` (خروجی سرور: `deploy: OK`، Warm-up سالم).**

- **FIX-014:** کارت کد تخفیف شکل بلیت فشرده دارد (`coupon-card.tsx`)؛ کد و دکمه کپی یک المان‌اند (`coupon-code-chip.tsx`). بدون گرادیان.
- **FIX-015:** عقب بردن تاریخ انقضا در پنل اعلان تمدید می‌سازد (`src/lib/notifications/coupon-extension.ts`). کد خصوصی: کاربرانی که قبلاً کد را داشتند و سهمیه‌شان مانده. کد عمومی: فقط اگر قبلاً با اعلان معرفی شده باشد؛ کد اعلام‌نشده لو نمی‌رود. **محدودیت:** یادآوری انقضا بعد از تمدید دوباره فرستاده نمی‌شود (NEW-08).
- **FIX-016:** سبد زیر کد تخفیف، مبلغ کم‌شده را نشان می‌دهد.
- **FIX-017 (تصمیم مالک):** کاربر تازه بعد از تأیید پیامک مرحله «خوش آمدید» را می‌بیند (`welcome-form.tsx`، `POST /api/v1/account/welcome`): نام و کد دعوت، هر دو اختیاری. کد دعوت فقط تا یک ساعت بعد از ساخت حساب و فقط یک بار ثبت می‌شود (`complete-signup.ts`). کد لینک `/r/CODE` تا ۳۰ روز در مرورگر می‌ماند (`pending-code.ts`) و موقع ساخت حساب خودکار ثبت می‌شود.
- **FIX-018 (تصمیم مالک):** دعوت‌کننده اعلان ثبت‌نام را با نام و شماره پوشیده دوستش می‌گیرد. شماره پوشیده فقط از `maskPhoneNumber` می‌آید (نویسه‌های Isolate جهت را در متن فارسی درست نگه می‌دارند).
- تست: `coupon-extension.itest.ts`، `complete-signup.itest.ts`، `pending-code.test.ts`.

---

**پاداش دعوت دوستان، FIX-012 (دور ۲، مرحله ۲، 2026-12-25). روی VPS نصب شد: `697ec2e` (خروجی سرور: `deploy: OK`، Warm-up سالم).** پاداش قدیمی (کد تخفیف اولین خرید) و زیرساختش حذف شد.

- **قانون (تصمیم مالک):** درصدی از همه خریدهای هر دوست. مبنا: کالاها بعد از تخفیف، بدون هزینه ارسال. درصد و مدت (ماه؛ خالی = همیشه) در `/dashboard/settings/referral`؛ با درصد صفر، مشتری صفحه دعوت را نمی‌بیند.
- **دوره:** از روز ۲۴ یک ماه شمسی تا پایان روز ۲۳ ماه بعد به وقت تهران، فقط بر اساس تاریخ «تحویل». سفارشی که قبل از واریز مرجوع شود حساب نمی‌شود. کد: `src/lib/referrals/period.ts`، `rewards.ts`، `reward-math.ts`.
- **واریز:** از روز اول ماه بعد و فقط با تأیید در `/dashboard/referral-rewards` (`WALLET_MANAGE`)؛ Timer ندارد. واریز و ثبت `ReferralPayout` در یک Transaction است (`pay-rewards.ts`، کلید `referralRewardKey`). اگر جمع از زمان باز شدن صفحه عوض شده باشد، واریز رد می‌شود.
- **حریم خصوصی (تصمیم مالک):** دعوت‌کننده فقط پاداش هر دوست را می‌بیند، نه مبلغ خرید را.
- **محدودیت:** مرجوعی بعد از واریز، پاداش را پس نمی‌گیرد. تغییر درصد یا مدت روی همه دوره‌های واریزنشده اثر دارد.
- تست: `referral-rewards.itest.ts`، `period.test.ts`.

---

**رفع ایراد سایت، دور ۲، مرحله ۱ (2026-12-24). روی VPS نصب شد: `e6adf3d` (خروجی سرور: `deploy: OK`، Warm-up سالم).**

- **FIX-006:** پرداخت‌شده و مانده در پنل از رکوردهای `Payment` حساب می‌شود (`src/lib/payments/order-balance.ts`)، نه از `Order.paidAmount/remainingAmount` که برای پرداخت آنلاین صفر می‌مانند. ثبت دریافت برای سفارش تسویه‌شده، لغوشده، مرجوعی یا بیشتر از مانده رد می‌شود. **محدودیت:** دو ثبت دقیقاً هم‌زمان با Transaction بسته نشده است.
- **FIX-007:** `POST /api/v1/checkout` فقط `online` (با یا بدون کیف پول) می‌پذیرد. نقدی و ترکیبی فقط در پنل است.
- **FIX-008 (تصمیم مالک):** برداشت حداقل مبلغ ندارد؛ هر مبلغ بالای صفر تا سقف موجودی.
- **FIX-009 (تصمیم مالک):** سفارش دستی پنل هم قیمت شگفت‌انگیز را می‌گیرد؛ فرم و سرور از `computeLivePrice` استفاده می‌کنند.
- **FIX-010 (تصمیم مالک):** `/account/coupons` کدهای خصوصی مشتری، کدهای عمومیِ اعلام‌شده با اعلان و کدهای استفاده‌شده را کارت می‌کند (`get-user-coupons.ts`، `coupon-card.tsx`). کد عمومی اعلام‌نشده نمایش داده نمی‌شود.
- **FIX-011:** سبد خالی `MobileBottomBar` را خودش نشان می‌دهد؛ سبد پر نوار ثبت سفارش را دارد.
- **FIX-013:** منوی پنل گروه‌بندی و اسکرول دارد. **بخش تازه پنل** در یکی از گروه‌های `dashboard-nav.ts` می‌آید و تعداد در `dashboard-nav.test.ts` به‌روز می‌شود.

---

**رفع ایراد سایت، دور ۱ (2026-12-24). روی VPS نصب شد: `42982db`، سالم (خروجی سرور). گزارش و فهرست ایرادها: مخزن `Carpet-reports`، پوشه `Site-Fixes`.**

- **FIX-001:** نمودار ساختگی قیمت از صفحه محصول حذف شد.
- **FIX-002:** صفحه اول پنل فقط از دیتابیس می‌خواند. **تعریف فروش (تصمیم مالک):** جمع `amount + walletAmount` پرداخت‌های `paid`؛ شارژ کیف پول و پول برگشت‌خورده فروش نیست. روز و ماه به وقت تهران و شمسی است. مبلغ کالای پرفروش، سهم آن از پول رسیده بدون هزینه ارسال است. **محدودیت:** پولی که مدیر دستی به کیف پول برمی‌گرداند (پرداخت دستی یا مرجوعی) به Payment وصل نیست و از فروش کم نمی‌شود. تست: `dashboard-overview.itest.ts`.
- **FIX-003:** `robots.ts` و `sitemap.ts` (در لحظه درخواست ساخته می‌شود). همه آدرس‌های گوگل از ثابت `SITE_URL` در `src/lib/seo/site.ts` می‌آیند، نه از Env. بخش‌های خصوصی هدر `X-Robots-Tag: noindex` دارند. **هر صفحه تازه** باید در `PUBLIC_STATIC_PATHS` یا `PRIVATE_PATH_PREFIXES` باشد، وگرنه `seo.test.ts` می‌شکند. صفحه عمومی عنوان و توضیح را با `publicPageMetadata` می‌سازد.
- **FIX-005 (تصمیم مالک):** سفارش مشتری هم مثل سبد، کمترین قیمت بین تخفیف Variant و شگفت‌انگیز زنده را می‌گیرد (`src/lib/cart/live-offers.ts`). از FIX-009 سفارش دستی پنل هم همین قیمت را می‌گیرد. تست: `checkout.itest.ts`.
- **FIX-004 (قانون مالک):** هزینه ارسال فقط در `quoteShipping` (`src/lib/shipping/quote.ts`) روی سرور حساب می‌شود. ترتیب: (۱) رایگان، اگر کلید روشن است و مبلغ کالاها بعد از تخفیف به حد رسیده؛ (۲) حتی یک کالای پس‌کرایه، کل سفارش پس‌کرایه با هزینه صفر؛ (۳) همه پیش‌کرایه، یک مبلغ ثابت برای کل سفارش. متن نمایشی فقط از `formatShipping` می‌آید؛ پس‌کرایه هرگز «رایگان» یا «۰ تومان» نوشته نمی‌شود. سبد `expectedTotal` و `expectedShippingMethod` را می‌فرستد و هر تفاوت با محاسبه سرور `409` است، بدون ساخت سفارش. در سفارش دستی، هزینه خالی یعنی همین قانون و عدد مدیر جای آن را می‌گیرد. محصول پیش‌کرایه بدون «مبلغ ثابت پیش‌کرایه» ذخیره نمی‌شود. پاداش پرداخت آنلاین حالا در سبد هم دیده می‌شود. تست: `checkout.itest.ts`.

---

**دامنه منتقل شد: سایت اصلی روی `https://saghatchi.ir` است (2026-12-24، خروجی VPS از مالک).**

- `DOMAIN=saghatchi.ir`، `EXTRA_NAMES=www.saghatchi.ir staging.saghatchi.ir`، `HSTS_MAX_AGE=300`، `NEXT_PUBLIC_APP_URL=https://saghatchi.ir` (فایل و Container). گواهی هر سه نام تا 2027-03-24. صفحه اصلی، `/login` و `/api/ready` = `200`؛ `www` و `staging` = `301` به آدرس اصلی. `final-check.sh saghatchi.ir`: صفر خطا. نسخه نصب‌شده: `7738de3` (بدون هشدار nginx، بررسی نهایی صفر خطا). پرداخت: `sandbox`.
- **آزمایش گوشی روی آدرس جدید درست بود (گزارش مالک):** باز شدن سایت، ورود با پیامک، نقشه و آدرس، خرید آزمایشی و برگشت به `saghatchi.ir`.
- **پاک‌سازی داده آزمایشی انجام شد (خروجی VPS):** Backup تازه موفق، بعد `DONE: orders left 0, wallets left 0` (۱۹ سفارش، ۱۹ پرداخت، ۲ کیف پول، از جمله خرید واقعی `10012`، به خواست مالک). موجودی کالا برنگشت (۱۶ عدد «فرش ماشینی / ۱۲ متری»). محصول، نظر، کد تخفیف و کاربر آزمایشی را مالک خودش در پنل پاک یا ویرایش می‌کند.
- **NOT VERIFIED:** خروجی خود `switch` دیده نشد (فقط نتیجه‌اش)؛ صفحه تأیید اینماد روی آدرس جدید.
- **TODO:** اطلاعات اصلی فروشگاه در پنل؛ بعد `set-zarinpal-mode.sh production` و یک خرید واقعی کم‌مبلغ (مالک تأیید کرده)؛ Variable گیت‌هاب `NEXT_PUBLIC_APP_URL`؛ بعد از ۷ روز بالا بردن HSTS و TTL.
- **DNS (عکس پنل لیارا):** `saghatchi.ir`، `staging`، `media` و `media-staging` همه `A` به `185.165.28.58`؛ `www` از نوع `CNAME` به `saghatchi.ir`؛ TTL دو دقیقه. دامنه درگاه زرین‌پال `saghatchi.ir` است و دامنه‌ها به کلید نشان اضافه شدند (گزارش مالک).
- `299501c` روی VPS نصب شد. اولین `prepare` شکست خورد: آزمایش فوری بعد از `nginx -s reload` هنوز تنظیم قدیمی را می‌دید (۱۵ از ۱۵ بار محلی بازتولید شد). اسکریپت حالا تا ۱۵ ثانیه تکرار می‌کند.
- **هشدارهای CI و nginx پاک شد:** `http2 on;`، سقف ۸۱۹۲ فایل باز برای nginx، مقدارهای ساختگی Build فقط داخل همان `RUN`، `actions/checkout` پین‌شده، متغیرهای بی‌استفاده تست، و تست سبد Mongo که فقط در Job یکپارچه اجرا می‌شود. قالب nginx بعد از `update.sh` با `edge.sh mode production` و سقف فایل با `edge.sh up` (ساخت دوباره nginx) روی VPS اعمال می‌شود.

---

**برنامه و اسکریپت انتقال دامنه (2026-12-24).**

- **برنامه گام‌به‌گام:** `docs/CUTOVER-PLAN.md`. اسکریپت: `scripts/vps/cutover.sh check|prepare|switch|rollback`. `switch` تا آماده نشدن DNS چیزی را عوض نمی‌کند و در شکست خودش برمی‌گردد. تست: `scripts/ci/cutover-test.sh` (۲۱ مورد، `docker` و `curl` ساختگی). **NOT VERIFIED:** گواهی واقعی و DNS واقعی.
- **یک آدرس اصلی:** nginx هر نام دیگر (`www`، `staging`) را با 301 به `DOMAIN` می‌برد، تا Cookie ورود و برگشت از درگاه روی یک دامنه باشد. فعلاً اثری ندارد چون `EXTRA_NAMES` خالی است.
- **تمرین برگشت نسخه (خروجی VPS):** موفق؛ برگشت ۱۰ ثانیه، بازگشت با Warm-up ۱۶ ثانیه.
- **TODO:** مرحله ۰ برنامه (عکس DNS، TTL، دامنه در نشان و زرین‌پال، `prepare`).

---

**DNS ایرانی برای برنامه و ابزار پاک‌سازی روز افتتاح (2026-12-24، `bb000ed`). DNS روی VPS نصب و تأیید شد (`final-check.sh`: صفر خطا، چهار DNS جواب یکسان؛ ورود با پیامک درست). پاک‌سازی هم در 2026-12-24 اجرا شد.**

- **DNS (تصمیم مالک):** فقط سرویس `app` در `docker-compose.prod.yml`: `178.22.122.100`، `1.1.1.1`، `185.51.200.2` به همین ترتیب. جزئیات: `docs/EXTERNAL-SERVICES.md`.
- **پاک‌سازی داده آزمایشی:** `scripts/vps/launch-cleanup.sh` (پیش‌فرض فقط فهرست؛ `--keep <شماره سفارش>`، `--apply`). اصل کار را مالک تأیید کرده؛ **فقط روز افتتاح، قبل از `production`** اجرا شود. همه حذف‌ها یک Transaction است. تست روی `mongod` 8.0.40 محلی با `mongosh` واقعی ✅ (بدون Auth؛ `docker` و `systemctl` ساختگی).
- **تمرین نهایی:** هر ۱۰ مورد درست شد (گزارش مالک، `docs/REHEARSAL-CHECKLIST.md`).

---

**برگشت پول در لغو سفارش + اصلاح ایرادهای تمرین مالک (2026-12-24، `02721f8`). روی VPS نصب شد و مالک کد خصوصی، برگشت پول، عکس نظر و هشدار آدرس را تأیید کرد.**

- **لغو سفارش = برگشت خودکار پول به کیف پول.** `src/lib/orders/change-order-status.ts` وضعیت، موجودی کالا و پول را در یک Transaction انجام می‌دهد؛ تغییر وضعیت شرطی است (قبلاً دو لغو هم‌زمان موجودی را دو بار برمی‌گرداند). منطق پول: `refund-cancelled-order.ts`، کلید `payment-refund:<paymentId>`. Payment پرداخت‌شده ← `refunded`؛ Payment نیمه‌کاره با سهم کیف پول ← `cancelled` و همان سهم برمی‌گردد. رکورد «بررسی دستی» دست نمی‌خورد.
- پرداختی که بعد از لغو یا هم‌زمان با آن تأیید شود هم به کیف پول می‌رود (Callback و شروع پرداخت). سفارش لغو/مرجوع‌شده دیگر قابل پرداخت نیست.
- **خودکار برنمی‌گردد:** پرداخت دستی (نقد، کارتخوان، کارت‌به‌کارت، چک) و وضعیت «مرجوعی»؛ ادمین از کیف پول مشتری ثبت می‌کند. سفارش‌هایی که قبل از این نسخه لغو شده‌اند خودکار اصلاح نمی‌شوند.
- جستجوی مشتری، کاربر، سفارش، چک و کد تخفیف ارقام فارسی را می‌پذیرد؛ فرم کد خصوصی برای نتیجه خالی پیام می‌دهد. هشدار الزامی کنار استان و شهر نمایش داده می‌شود. فرم نظر دلیل نبودن انتخاب عکس را می‌گوید (قانون «فقط خریدار تحویل‌گرفته» تغییر نکرد).
- **تست:** Lint ✅ Typecheck ✅ Unit ۱۲۰۴ ✅ Build ✅ Integration ۶۷ ✅ روی `mongod` 8.0.40 محلی با Replica Set (`cancel-refund.itest.ts`: لغو هم‌زمان، لغو هم‌زمان با تأیید درگاه). رفتار روی VPS: گزارش مالک (بالا).

---

**زرین‌پال و نقشه روی VPS (2026-12-23، خروجی سرور و گزارش مالک):**

- زرین‌پال: Merchant (۳۶ کاراکتری) روی Sandbox و درگاه واقعی `code 100` گرفت؛ `NEXT_PUBLIC_APP_URL=https://staging.saghatchi.ir`. خرید Sandbox موفق: سفارش `10001`، `paid` با `refId`. لغو: سفارش `10002`، کد `-51`.
- پرداخت واقعی یک بار انجام شد (پایین). `ZARINPAL_MODE` فقط با تأیید مالک `production` می‌شود.
- آزمایش مالک روی `e95bdfd` (2026-12-24): انصراف = «پرداخت ناموفق بود»؛ انصراف از پرداخت ترکیبی = موجودی کیف پول برگشت؛ خرید موفق درست. Sandbox کامل است.
- **نقشه درست شد:** علت، دامنه‌های مجاز کلید `web.` در پنل نشان بود. کلید در Build از Variable گیت‌هاب (Environment ‏`vps-production`) می‌آید، نه از `.env.production`.
- **پر شدن خودکار آدرس:** طبق پنل نشان، کلید «نقشه وب» فقط سرویس‌های نمایش نقشه را دارد. درخواست حالا از سرور می‌رود: `GET /api/v1/locations/reverse` (ورود لازم، ۲۰ در دقیقه برای هر کاربر) با کلید جدای `NESHAN_SERVICE_API_KEY` (اختیاری، هرگز به مرورگر نمی‌رسد). نام استان/شهر به فهرست خودمان وصل می‌شود (`src/lib/neshan/reverse-geocode.ts`). نصب کلید: `scripts/vps/set-neshan-service-key.sh`. اگر آدرس پیدا نشود، فرم پیام می‌دهد (قبلاً پیام با بسته شدن نقشه گم می‌شد). روی VPS نصب و تأیید شد (2026-12-24، نسخه `76fb327`، اسکرین‌شات مالک: استان، شهر و آدرس پر شد).
- **پلاک، طبقه، واحد (2026-12-24):** سه فیلد متنی (`plaque` الزامی؛ `floor`/`unit` اختیاری؛ حداکثر ۱۰ نویسه) در `Address` و `Order.shippingAddress`، در یک ردیف (`address-unit-fields.tsx`) در فرم مشتری و فرم سفارش پنل. متن نمایشی فقط از `formatAddressLine` می‌آید. Migration لازم نیست: مدل‌ها پلاک را اجباری نمی‌کنند، ولی API آدرس و سفارش بدون پلاک را رد می‌کند و سبد خرید برای آدرس قدیمی بدون پلاک لینک ویرایش نشان می‌دهد. نسخه الزامی روی VPS نصب شد (`751b0cf`)؛ **NOT VERIFIED:** ظاهر آن روی گوشی واقعی.
- **پرداخت واقعی کم‌مبلغ (2026-12-24): موفق، طبق گزارش مالک**، روی `751b0cf`. بعد از آن حالت به `sandbox` برگشت (خروجی سرور: `payment mode in the running app: sandbox`). تغییر حالت فقط با `scripts/vps/set-zarinpal-mode.sh production|sandbox`. **NOT VERIFIED:** `refId`، وضعیت در پنل زرین‌پال و تسویه بانکی (عکسی دیده نشد).
- **فاز ۱۱:** جدول اثر قطع سرویس‌ها در `docs/EXTERNAL-SERVICES.md`. درخواست‌های sms.ir حالا ۱۰ ثانیه سقف دارند (قبلاً ورود می‌توانست معلق بماند). سپهر منتظر اطلاعات بانک است.
- **فاز ۱۲ (شروع شد):** `gitleaks` روی کل تاریخچه (۴۱۹ Commit): صفر یافته. `npm audit --omit=dev`: ۰ Critical، ۹ High بدون نسخه اصلاحی سازگار (`docs/SECURITY-DEBT.md`). `scripts/vps/final-check.sh` (فقط‌خواندنی) روی VPS با `36e82fb` صفر `FAIL` داد (2026-12-24): فقط پورت‌های 22/80/443 عمومی‌اند، TLS 1.0/1.1 خاموش، HSTS روشن، مسیرهای Cron و Warm-up بسته، گواهی تا 2027-03-09، ۸ Timer فعال.
- **DNS (خروجی همان اجرا):** `api.sms.ir`، `payment.zarinpal.com` و `api.neshan.org` با `1.1.1.1`، `8.8.8.8` و دو DNS ایرانی (`178.22.122.100`، `185.51.200.2`) پیدا می‌شوند. `mabna.shaparak.ir` (سپهر) با هیچ‌کدام پیدا نشد؛ آدرس درست را باید بانک بدهد. DNS ایرانی برای Container برنامه اضافه شد (بالای همین بخش).
- **فاز ۱۲/۱۳، ابزار آماده:** `scripts/vps/load-check.sh` (فقط GET، ۵/۱۰/۲۰ کاربر، توقف خودکار) و `docs/REHEARSAL-CHECKLIST.md`. تست بار روی VPS با `f883e3f` ‏`PASS` شد: ۲۰ کاربر هم‌زمان، ۷۶ درخواست در ثانیه، p95 برابر ۶۳۲ms، صفر خطا، بدون Restart. نتیجه ۱۰ مورد تمرین در همان فایل ثبت است.
- **Backup تصاویر سایت اصلی (2026-12-24، خروجی VPS):** اولین اجرا `SUCCESS`، ۳ تصویر در هر دو مقصد، صفر خطا (Run `20261223T225015Z`)؛ دیتابیس `20261223T224518Z-b90094df` هم در هر دو `VERIFIED`. Restore هر دو مقصد تأیید شد: ۳ فایل، یکسان با اصل. یک فایل محصول (`a4c8abc7…`) روی دیسک هست و در آن Backup نیست (جدیدتر از Backup یا بی‌ارجاع؛ بررسی نشده).

---

**آخرین کار: دو اصلاح پرداخت بعد از خرید آزمایشی Sandbox (Dec 2026).**

- **لغو پرداخت زرین‌پال (کد `-51`) حالا شکست قطعی است** وقتی مشتری از درگاه برگشته باشد: Payment/شارژ `failed`، سهم کیف پول یک بار برمی‌گردد. دلیل: معنی رسمی در مستند `errorList` «پرداخت ناموفق» است و لغو واقعی در Sandbox همین کد را داد. در Cron (مشتری شاید هنوز در درگاه است) و برای `-50/-53/-54` رفتار قبلی (`pending` + بررسی دستی) مانده است. یادداشت‌های قدیمی‌تر پایین درباره `-51` با این جایگزین شده‌اند.
- **حداقل مبلغ درگاه ۱٬۵۰۰ تومان** (`src/lib/payment/wallet-split.ts`): اگر باقی‌مانده پرداخت ترکیبی کمتر شود، سهم کیف پول کم می‌شود تا درگاه رد نکند؛ پیش‌نمایش سبد خرید همان تابع را استفاده می‌کند.

---

**وضعیت سایت اصلی VPS (2026-12-23، خروجی VPS از مالک):** `storefront-app` روی Image `76ab878` سالم است؛ `read_only=true`، سقف حافظه 1536m، صفر خطای نوشتن، Warm-up موفق، صفحه‌ها `200`.

- مدیریت شهرها روی VPS نصب است (`/api/v1/cities/manage` بدون ورود = `401`). ۳۱ استان ثبت است؛ مالک فایل Excel را قبل از این نسخه Import کرده بود. **NOT VERIFIED:** افزودن/ویرایش/غیرفعال/حذف شهر روی سایت اصلی؛ تعداد شهرهای ثبت‌شده.
- Staging روی `staging-isr1-e1b4263` با همان Mountها و یک Restart تأیید شد.

---

**اصلاح CI (2026-12-23):** Job `edge` روی `9297fb5` شکست خورد چون پورت 443 روی Runner گیت‌هاب اشغال بود (`address already in use`)؛ ۱۰ خطای دیگر دنباله همان بود. اشغال‌کننده از لاگ معلوم نیست. `edge-compose-test.sh` حالا تا ۶۰ ثانیه برای آزاد شدن پورت صبر می‌کند، فقط همین خطا را تا ۳ بار تکرار می‌کند و نام پردازش اشغال‌کننده را چاپ می‌کند. CI بعد از اصلاح (`76ab878`) سبز شد (تأیید مالک).

- **اصلاح دوم (2026-12-24):** روی `5e65fdb` دوباره شکست خورد. اشغال‌کننده معلوم شد: `outbound-proxy` خود Runner گیت‌هاب روی `127.0.0.2:443` است و آزاد نمی‌شود، پس صبر کردن کافی نیست. تست حالا nginx را فقط در CI روی `127.0.0.1` منتشر می‌کند؛ `docker-compose.prod.yml` تغییر نکرد و تست 05 هنوز پورت‌های واقعی VPS را می‌سنجد. خطا و اصلاح با Docker واقعی محلی بازتولید شد. Image ‏`e95bdfd` منتشر و روی VPS نصب شد، یعنی CI سبز بود.

---

**آخرین کار: مدیریت شهرها در `/dashboard/settings/provinces-cities` (افزودن، ویرایش، غیرفعال، حذف) و Import گروهی (Dec 2026).**

- **استان ثابت است** (فقط خواندنی، بدون API افزودن/حذف). سطح مدیریت «شهر» است، نه «شهرستان».
- **`City` دو فیلد جدید گرفت:** `source` (`import`|`manual`، سند قدیمی = `import`) و `nameLocked`. Migration لازم نیست.
- **منطق در `src/lib/locations/manage-cities.ts`:** کد شهر دستی خودکار `C-0001` (Counter با کلید `city-manual-code`)؛ نام تکراری در یک استان با `cityNameKey` رد می‌شود (فاصله/نیم‌فاصله/حروف عربی/همزه بی‌اثر). تغییر نام، `Address.city` همان استان را در همان Transaction به‌روز می‌کند؛ `Order` (Snapshot) هرگز. حذف فقط برای شهر دستیِ بدون آدرس و سفارش؛ بقیه فقط غیرفعال.
- **Import:** `bulkWrite` داخل `runInTransaction` (قبلاً یک درخواست به ازای هر شهر). تصمیم‌ها در تابع خالص `plan-city-writes.ts`: وضعیت فعال/غیرفعال و نامِ دستی حفظ می‌شود؛ شهر دستیِ هم‌نام، کد رسمی فایل را می‌گیرد و تکراری نمی‌شود.
- **API:** `GET /provinces/manage`، `GET /cities/manage?province=` (`LOCATIONS_READ`)؛ `POST /cities`، `PATCH|DELETE /cities/[id]` (`LOCATIONS_MANAGE`، با Activity Log).
- **UI:** `provinces-cities-manager.tsx` (آکاردئون)، `province-cities-panel.tsx`، `locations-import-card.tsx`.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۷۶) Build ✅؛ `test:integration` ✅ (۳۸) روی Mongo 9 محلی با Replica Set؛ صفحه در Chrome با فایل واقعی (۳۱ استان، ۱۴۵۹ شهر، حدود ۱ ثانیه محلی) تست شد. **NOT VERIFIED:** Import و ویرایش روی دیتابیس Production.
- **Branch:** از `main` در `docker-migration` ادغام شد (2026-12-23)؛ اینجا Import فقط `.xlsx` می‌پذیرد (`exceljs`). بعد از ادغام: Unit ۱۱۸۱، Integration ۵۸ و Build سبز. روی VPS نصب شد (`76ab878`).

---

**مقاوم‌سازی app سایت اصلی، F1 و F2 (2026-12-23): روی Staging و سایت اصلی Deploy و تأیید شد.**

- F1 معماری A: `read_only` + `tmpfs` روی `/tmp` و `route-cache` (256m) + Volume کش تصاویر. F2: `1536m` بدون Swap، ۳ CPU، ۵۱۲ PID.
- کش ISR بعد از هر شروع Container خالی است؛ `monitor.sh` یک بار به ازای هر شروع، Warm-up می‌زند.
- سقف کش تصاویر Next: `maximumDiskCacheSize` = 1 GB (فقط Build داکر).
- Staging همان Mountها را دارد و باید با Image `staging-isr1-<sha>` اجرا شود. **ترتیب:** اول Staging، بعد سایت اصلی (Rollback خودکار `deploy.sh` همان Compose را استفاده می‌کند).
- **تصمیم مالک:** شروع با زرین‌پال؛ سپهر بعد از رسیدن اطلاعات از بانک. Merchant واقعی معتبر است (بالای همین بخش).

---

**هشدار بیرون از سرور (2026-12-23): روی VPS فعال و تأیید شد.** در آزمایش مالک، UptimeRobot هشدار Down (`404`) و Up را روی گوشی فرستاد.

- `monitor.sh` هر دقیقه همه بررسی‌ها و سلامت Backup را می‌بیند. تا وقتی همه سالم‌اند، `https://media.saghatchi.ir/status` جواب `200` می‌دهد؛ بعد از دو شکست پشت سر هم `404`. UptimeRobot این آدرس را پایش می‌کند. پیامک استفاده نمی‌شود.
- سلامت Backup را `backupctl watch` هر ساعت در `state/production-health.json` می‌نویسد (Backup قدیمی، ناموفق یا ناقص، و Backup تصاویر).
- محدودیت: اگر خود Timer مانیتور متوقف شود، فایل وضعیت قدیمی می‌ماند.
- مانیتور شکست Cronهای سایت و نبود اجرای موفق در ۲۶ ساعت را هم می‌بیند (`/var/lib/storefront/cron`).
- Cronهای سایت روی VPS نصب شدند؛ اجرای دستی هر دو Job موفق بود (2026-12-23).

---

**Backup رمزشده فایل‌های تنظیمات (2026-12-23): روی VPS نصب و تأیید شد** (Backup `20261223T074819Z-e8733454`، هر دو مقصد `VERIFIED`، ۳۶ فایل). دیتابیس‌های `carpet_rehearsal_*` حذف شدند. باز کردن بسته با کلید خصوصی NOT VERIFIED است.

- سرویس `storefront-backup-config-seal-production` (Root محدود، بدون شبکه) فهرست بسته فایل‌ها را رمز می‌کند. سرویس Backup متصل به شبکه فقط بسته رمزشده را از `BACKUP_CONFIG_SEALED_DIR` می‌گیرد.
- فهرست فایل‌ها: `scripts/backup/bk/configarchive.py`؛ هر محیط فقط Secretهای خودش را دارد. `rclone.conf` و کلید خصوصی TLS/GPG عمداً داخل بسته نیستند.
- مالک حذف دیتابیس‌های `carpet_rehearsal_src` و `carpet_rehearsal_dst` را تأیید کرد (دستور داده شد).

---

**Restore از فضای ابری تأیید شد (2026-12-23، خروجی VPS و لپ‌تاپ مالک):** Backup خودکار شبانه `20261223T024057Z-33a83d16` از ParsPack و Google Drive دانلود شد؛ SHA-256 درست و دو نسخه یکسان بودند.

- رمزگشایی با کلید خصوصی مالک (`…311CE830`) و Restore در MongoDB 8.0.4 جدا: ۲۱۶۷ سند، صفر خطا.
- دیتابیس `carpet`: هر ۳۶ Collection، تعداد اسناد و نام Indexها با دیتابیس زنده برابر بود. محتوای تک‌تک اسناد مقایسه نشد؛ Oplog صفر ورودی داشت.
- Timerهای `storefront-backupctl-production` و `-watch-production` فعال‌اند؛ اولین اجرای شبانه `SUCCESS` بود.
- **باز:** Backup فایل‌های تنظیمات، هشدار بیرون از سرور، Retention (خاموش)، Backup تصاویر Production (Backup شبانه بعدی بررسی شود)، دیتابیس‌های تمرینی `carpet_rehearsal_*` در MongoDB اصلی (حذف فقط با تأیید مالک).

---

**Backup سایت اصلی VPS نصب شد (2026-12-23، خروجی VPS از مالک):** کاربر `storefront-backup-production`، تنظیمات `/etc/storefront/production/`، مسیر `/opt/storefront/backups-production`، Broker جدا، Hook هشدار جدا (`/opt/storefront/backup-alert-hook-production.sh`؛ فقط Journal).

- **VERIFIED:** Preflight 9/9؛ Backup دیتابیس `20261222T225154Z-dbabb19f` در ParsPack Cloud و Google Drive (`SUCCESS`).
- تصاویر: دیتابیس `carpet` هنوز هیچ تصویری ندارد؛ Job با کد 3 تمام می‌شود تا اولین تصویر ثبت شود (عمدی؛ Backup دیتابیس مستقل و سالم است).
- **NOT VERIFIED:** Restore از مقصد ابری؛ وجود کلید خصوصی GPG روی لپ‌تاپ مالک (بررسی مجدد فردا).
- **باز:** Timer شبانه و Watch (دستور به مالک داده شد)، هشدار بیرون از سرور، Retention (خاموش)، Backup فایل‌های تنظیمات (`BACKUP_CONFIG_ENABLED=0`؛ `.env.production` هیچ نسخه‌ای بیرون از سرور ندارد).

---

**کلید GPG فعال Backup (2026-12-23):** `C8508888BD4E3E67D27F057EA14EFC60311CE830`. متن‌های قدیمی‌تر که `8132B5D3…` را کلید فعلی می‌دانند منسوخ‌اند. Restore دیتابیس Staging از نسخه محلی در 2026-12-17 موفق بود؛ Restore از مقصد ابری NOT VERIFIED است.

- ابزار Backup روی VPS در `/opt/storefront/backup-tools/phase10` است، نه مسیر داخل Unitهای Repository. Unitهای Production هنگام نصب با این مسیر و `/opt/storefront/backups-production` تنظیم می‌شوند.

---

**سایت اصلی VPS روی دیسک رفت (2026-12-23، خروجی VPS از مالک):** `storefront-app` با Image `441323e` سالم است. DNS و Certificate دامنه `media.saghatchi.ir` روی VPS فعال است. آپلود لوگوی برند و انتقال آن به `trash/` بعد از حذف تأیید شد.

- خطای پیامک: `.env.production` کلید نامعتبر sms.ir داشت (401)؛ با مقدار Staging جایگزین شد و ورود کار کرد.
- **کامل شد:** `FTP_*` از `.env.production` حذف شد؛ `/_next/image` با `200 image/webp` جواب داد؛ `storefront-media-purge.timer` فعال است (اجرای دستی: صفر حذف). هیچ سرویس VPS به هاست دانلود وابسته نیست؛ مالک می‌تواند آن را لغو کند. فضای ابری ParsPack سرویس جداست.
- Rollback به Image قدیمی‌تر از `124899e` ممکن نیست (به `FTP_*` نیاز دارد).
- **پیش از مشتری واقعی:** Backup خودکار Production (دیتابیس و تصاویر) نصب نشده است.

---

**Backup تصاویر Staging (2026-12-23، خروجی VPS از مالک):** Staging روی Image `124899e` بدون `FTP_*` سالم است. ابزار `/opt/storefront/backup-tools/phase10` به‌روز شد و `BACKUP_IMAGES_ENABLED=1` فقط در Staging است.

- اولین اجرا `SUCCESS` با `archived=0` داد: دیتابیس Staging هیچ تصویر ثبت‌شده‌ای نداشت (دو فایل محصول یتیم بودند). این Backup واقعی حساب نمی‌شود.
- اصلاح: صفر ارجاع تصویر دیگر `SUCCESS` نیست؛ Job با خطا تمام می‌شود. فروشگاه بدون هیچ تصویر هم همین خطا را می‌گیرد (عمدی).
- **VERIFIED روی Staging (Run `20261222T220557Z`):** ۲ لوگوی برند به فضای ابری ParsPack و Google Drive رفت. `images-restore` از هر دو مقصد `PASS` داد و فایل‌ها با `cmp` با اصل یکسان بودند.
- **NOT VERIFIED:** حجم زیاد، Timer خودکار، و هر نوع Backup برای Production (کاربر، تنظیمات و کلید Production هنوز نصب نشده‌اند).

---

**تصمیم مالک (2026-12-22): هاست دانلود کنار رفت. این یادداشت بر همه متن‌های قدیمی‌تر درباره FTP یا هاست دانلود مقدم است.**

- تصاویر فقط روی دیسک VPS. کد FTP و `basic-ftp` حذف شد. Adapter: `src/lib/media/storage.ts`.
- `FTP_*` و `MEDIA_DRIVER` حذف شدند. متغیر دامنه: `MEDIA_PUBLIC_BASE_URL`.
- Backup تصاویر: فضای ابری ParsPack **و** Google Drive؛ Restore کامل با `images-restore`.
- راهنما: `docs/MEDIA-VPS-RUNBOOK.md`. **NOT VERIFIED:** Production، Backup و Restore واقعی تصاویر.

---

**رسانه دیسک روی Staging تأیید شد (2026-12-22، خروجی‌های VPS از مالک):** Image `staging-isr0-7fde13a…` با `MEDIA_DRIVER=local`؛ HTTPS دامنه `media-staging`، تحویل Nginx، `/_next/image`، آپلود لوگوی برند از پنل و رفتن آن به `trash/` بعد از حذف برند.
- **NOT VERIFIED:** `media-purge.sh` و Timer، سایر Uploaderها، Production.
- **باز:** Restore کامل تصاویر، Mirror روی ParsPack، Orphan report برای دیسک. Production هنوز `ftp` و Image قدیمی است.

---

**فعال‌سازی رسانه Staging (2026-12-22):** DNS و Certificate برای `media-staging.saghatchi.ir` روی VPS فعال است (خروجی مالک: HTTPS 404، سایت 200، Timer تمدید enabled). پیش‌فرض Build و Setup مربوط به Staging همین دامنه است. هنوز باقی است: Recreate کردن Nginx، `MEDIA_DRIVER=local` در `.env.staging`، تست Upload.

---

**آخرین کار: تحویل رسانه از دیسک VPS (Dec 2026، `docker-migration`). فقط کد و تست؛ Deploy نشده.**

- Compose: `/opt/storefront/media` (App: rw؛ Nginx: فقط `public` به‌صورت ro). Staging پوشه جدا دارد. Init Container مالکیت را 1001 می‌کند.
- Nginx: `media.conf.tpl` فقط با `MEDIA_DOMAIN` / `MEDIA_STAGING_DOMAIN` در `edge.env` ساخته می‌شود. بلوک HTTPS فقط وقتی Certificate هست.
- محافظ دیسک: `MEDIA_MIN_FREE_MB` (پیش‌فرض 10240). Timer پاک‌سازی: `storefront-media-purge.*` (خودکار نصب نمی‌شود).
- **فعال‌سازی (با تأیید مالک):** DNS، صدور Certificate دامنه رسانه، `edge.sh mode production`، ساخت دوباره Nginx، نصب Timer، بعد `MEDIA_DRIVER=local`. برای Staging: `STAGING_FTP_PUBLIC_BASE_URL` و `FTP_PUBLIC_BASE_URL` برابر دامنه رسانه Staging.
- **باز:** Restore کامل تصاویر، Mirror روی ParsPack، Orphan report برای دیسک.

---

**آخرین کار: Adapter رسانه + Driver دیسک VPS (Dec 2026، `docker-migration`). فقط کد و تست؛ Deploy نشده.**

- `MEDIA_DRIVER=ftp|local` (پیش‌فرض `ftp`). ورودی Adapter همان `src/lib/media/ftp-storage.ts` است؛ Driver دیسک در `local-storage.ts`.
- حذف در حالت local: انتقال به `trash/`. پاک‌سازی ۳۰روزه: `scripts/ops/media-purge-trash.mjs` (پیش‌فرض Dry-run؛ Timer ندارد).
- Backup: Review حذف‌شده در Manifest نیست. `bk/images.py` و Template در `docker-broker.py` باید با هم روی VPS به‌روز شوند.
- **هنوز `local` را روی VPS فعال نکنید:** Volume در Compose، Virtual Host رسانه در Nginx، Timer پاک‌سازی، محافظ فضای دیسک، Orphan report برای دیسک و Restore کامل تصاویر ساخته نشده‌اند.

---

**آخرین کار: ایمنی رسانه + رفع دو باگ آن (Dec 2026، `docker-migration`). Deploy نشده.**

- مالکیت `publicId` بر اساس پوشه هر بخش بررسی می‌شود؛ قبل از حذف فایل، ارجاع‌ها در همه Collectionها بررسی می‌شوند؛ دامنه رسانه از Env است.
- اصلاح ۱: Review حذف‌شده (Soft) دیگر ارجاع حساب نمی‌شود، پس تصویرش حذف می‌شود.
- اصلاح ۲: سرور `FTP_PUBLIC_BASE_URL` را در Runtime می‌خواند. Imageهای Staging با `STAGING_FTP_PUBLIC_BASE_URL` (پیش‌فرض `/staging`) Build می‌شوند (برای بررسی سمت مرورگر).
- **باز:** (۱) بررسی ارجاع اتمیک نیست؛ `trash` سی‌روزه با Adapter دیسک VPS. (۲) `bk/images.py` هنوز Keyهای Review حذف‌شده را در Manifest می‌آورد؛ دانلود 404 و وضعیت PARTIAL می‌شود (از کد؛ اجرا نشده).
- **NOT VERIFIED:** Upload واقعی روی Staging و VPS.

---

**آخرین کار: مسترپرامپت فازبندی‌شده انتقال به VPS ثبت شد (Nov 2026). وضعیت: فقط مستند؛ هیچ فاز اجرا نشده.**

- **فایل:** `docs/MASTER-PROMPT-VPS-MIGRATION.md` — ۱۵ فاز با دروازه خروج: VPS، GitHub/CI، پکیج‌ها، تست واقعی، ممیزی، MongoDB، ParsPack (FTP) به‌جای Cloudinary، Cron، Compose/Nginx/SSL، Backup (ParsPack + Google Drive)، سرویس‌های خارجی، امنیت، Staging، Cutover، بعد از Cutover.
- **تصمیم‌ها:** Branch کار `docker-migration`؛ ادغام در `main` فقط با دستور صریح؛ تصاویر روی دیسک VPS (قبلاً: ParsPack) با Cache در Nginx؛ Backup دیتابیس رمزنگاری‌شده روی ParsPack و Google Drive به‌علاوه نسخه محلی.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۸۲ موفق، ۳ Skip) Build ✅ (Env ساختگی).
- **NOT VERIFIED:** همه فازهای مسترپرامپت؛ سؤال‌های اولیه (بخش ۴ فایل) هنوز پاسخ داده نشده‌اند.

---

**آخرین کار: Docker Phase 1.1 — `ISR_STRICT` پیاده‌سازی شد (Nov 2026). وضعیت: Runtime واقعی MongoDB و Docker NOT VERIFIED.**

- **Workflow (`docker-image.yml`):** VERIFIED — اجرای Actions روی `docker-migration` برای `f65a527` (run 45936787652) و برای `7669af2` (run 46057749972، ۲ دقیقه ۵۶ ثانیه) موفق بود. اجرای Commit اصلاح تشخیص خطا بعد از Push بررسی و ثبت می‌شود.
- **ISR_STRICT:** `src/lib/db/isr-strict.ts`. فقط وقتی `ISR_STRICT=1` و `NEXT_PHASE` برابر `phase-production-build` نباشد، خطای DB در `catch` Getterها دوباره پرتاب می‌شود. قواعد تشخیص (`isDatabaseError`): (۱) نام خطا با `Mongo` شروع شود (`MongoServerError`، `MongoNetworkError`، `MongooseServerSelectionError`، `MongooseError` همگی با «Mongo» شروع می‌شوند)؛ (۲) یا `code` از کدهای شبکه باشد (`ECONNREFUSED`، `ETIMEDOUT`، `ENOTFOUND`، `ECONNRESET`، `EAI_AGAIN` و مانند آن؛ برای خطای DNS در `mongodb+srv` که `Error` ساده است)؛ (۳) زنجیره `cause` و `AggregateError.errors` تا عمق ۵ بررسی می‌شود؛ (۴) `ValidationError`/`CastError`/`DocumentNotFoundError`/`StrictModeError`/`VersionError` هرگز خطای DB نیستند (حتی با `cause`). نتیجه خالی عادی خطا نیست. تست با خطاهای واقعی Mongoose (`MongooseServerSelectionError`، `ValidationError`، `CastError`) در `isr-strict.test.ts` (۱۴ تست). `Dockerfile` فقط در Stage `runner` این متغیر را دارد.
- **Getterها (۱۶ `catch` در ۶ صفحه):** `page.tsx` (۱۱)، `categories`، `about`، `faq`، `terms` (هرکدام ۱)، `contact` (۲، شامل `getSocialLinks` تو در تو). Layout و Componentهای Storefront DB نمی‌خوانند. `homepage-products.ts` و `category-listing.ts` `catch` ندارند.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۸۲؛ ۱۴ تست `isr-strict.test.ts` با Env ساختگی و خطاهای واقعی Mongoose، نه Integration با MongoDB واقعی). Build بدون `DOCKER_BUILD` و بدون `ISR_STRICT` ✅ (بدون `standalone`)؛ Build با `DOCKER_BUILD=1` بدون MongoDB ✅. Runtime (standalone، DB ساختگی غیرقابل‌اتصال): بدون `ISR_STRICT` هیچ خطایی؛ با `ISR_STRICT=1` در بازتولید `MongooseServerSelectionError` پرتاب شد و صفحه `STALE` سپس `HIT` ماند. «نسخه سالم می‌ماند» و «بعد از برگشت DB محتوا جایگزین می‌شود» در پروژه آزمایشی VERIFIED شد (نه با MongoDB واقعی).
- **قرارداد Warm-up (فقط مستند؛ پیاده‌سازی در فاز Compose):** Route داخلی `POST` فقط؛ احراز هویت با Secret (هدر، مقایسه ثابت‌زمان، بدون لاگ/نمایش Secret)؛ فقط شش مسیر ثابت (`/`، `/about`، `/categories`، `/faq`، `/terms`، `/contact`) با `revalidatePath`؛ فقط بعد از آماده‌بودن MongoDB؛ سپس درخواست مجدد صفحات و تأیید محتوای واقعی پیش از پذیرش ترافیک عمومی. جزئیات Healthcheck/ترتیب راه‌اندازی در فاز Compose.
- **NOT VERIFIED:** MongoDB واقعی با ISR، `docker build`/اجرا (Daemon در این محیط نیست)، Build Vercel واقعی.

---

**آخرین کار: Docker Phase 1 — Dockerfile، `.dockerignore`، Workflow انتشار به GHCR (Nov 2026). وضعیت کلی: ناقص (Docker build و Push واقعی هنوز NOT VERIFIED).**

- **فایل‌ها:** `Dockerfile` (چندمرحله‌ای، `node:24-bookworm-slim`، کاربر غیر Root با UID 1001، `node server.js`، `HOSTNAME=0.0.0.0`)، `.dockerignore` (همهٔ `.env*` به‌جز `.env.example`، `.git`، `node_modules`، `.next`)، `.github/workflows/docker-image.yml` (Buildx، Actionها با SHA پین‌شده، `permissions` حداقلی، Tag = SHA کامل Commit، PR فقط Build بدون Push)، و `next.config.ts` (فقط `output: "standalone"` وقتی `DOCKER_BUILD=1`).
- **Vercel:** Build بدون `DOCKER_BUILD` همان قبلی است (`.next/standalone` ساخته نمی‌شود — اجرا و تأیید شد).
- **Build Env:** مقادیر Dummy فقط در Stage `builder` با `ENV` هستند (به Runner نمی‌رسند). `NEXT_PUBLIC_NESHAN_API_KEY` و `NEXT_PUBLIC_APP_URL` در زمان Build داخل Bundle کلاینت Inline می‌شوند؛ Workflow آن‌ها را از Repository Variables (نه Secret) می‌گیرد. اگر Variable تنظیم نشود، Image مقدار Dummy می‌گیرد و نقشه کار نمی‌کند.
- **ریسک شناخته‌شده:** صفحات ISR (`revalidate=60`) در Build با DB Dummy، خالی Prerender می‌شوند؛ اولین درخواست بعد از شروع Container محتوای خالی می‌بیند و تا بازسازی (با DB واقعی) همان می‌ماند. تصمیم لازم قبل از Cutover.
- **Runtime Env:** همهٔ متغیرهای `.env.example` (شامل تنظیمات رسانه) باید هنگام اجرای Container داده شوند؛ `env.ts` بدون آن‌ها Throw می‌کند.
- **NOT VERIFIED:** `docker build`/اجرای Container/کاربر Non-root/اندازه Image (Docker Hub از این محیط مسدود)، Push به GHCR و Visibility، ISR با DB واقعی، اسکن Git History (Clone سطحی).

---

**آخرین کار: تصویرهای «خالی» مینیاتوری برای سبد خرید، علاقه‌مندی‌ها، سفارش‌ها و اعلان‌ها (Nov 2026).**

- **فایل جدید:** `src/components/storefront/empty-illustration.tsx` (`EmptyIllustration`، `kind`: `cart | favorites | orders | notifications`). SVG ساده، بدون Hook و بدون `id`؛ ترنج + قالی گرد با ریشه + دو بوته + ستاره‌ها، و یک نماد برای هر صفحه (سبد بافت‌دار، قلب با ستاره، قالی لوله‌شده، زنگ با منگوله). همه رنگ‌ها از توکن‌های تم (`--color-primary`، `--color-primary-soft`، `color-mix`) و خطوط از `--sf-ink` می‌آیند؛ هیچ رنگ ثابت برندی نیست.
- **`EmptyState` مشترک:** Prop اختیاری `illustration` گرفت؛ `icon` اختیاری شد. صفحه‌هایی که تصویر اختصاصی ندارند (دسته‌بندی‌ها، درباره ما، سوالات متداول، قوانین، تماس، کد تخفیف، حالت «سفارش ثبت شد اما پرداخت شروع نشد» در سبد) همان آیکون قبلی را نگه داشتند.
- **جایگزین شد در:** `cart-page-client.tsx`، `favorites-grid.tsx`، `orders/page.tsx`، `notifications-chat.tsx` (کارت خالی)، `notification-bell.tsx` (پاپ‌آپ، تصویر کوچک‌تر). متن سبد و علاقه‌مندی‌ها یک توضیح کوتاه (قالی) گرفت.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۶۸) Build ✅ (Env ساختگی). در Chromium تأیید شد `var()` و `color-mix()` داخل صفت `fill` SVG درست حل می‌شوند. **NOT VERIFIED:** ظاهر روی گوشی واقعی و داخل خود صفحه‌ها (فقط طرح روی بوم جدا دیده شد).

---

**آخرین کار: عنوان هدر موبایل به «فرش سَقَطچی» تغییر کرد و فاصلهٔ دو خط بیشتر شد (Nov 2026).**

- **فایل:** `mobile-top-bar.tsx`. عنوان بدون «سرای»؛ شعار `mt-1` گرفت (۴px فاصلهٔ اضافه بین عنوان و شعار). اندازه/رنگ‌ها مثل دور قبل است.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۶۸) Build ✅ (Env ساختگی). **NOT VERIFIED:** ظاهر روی گوشی واقعی.

---

**آخرین کار: اصلاح متن کنار لوگوی هدر موبایل — اندازه و فاصلهٔ دو خط هم‌اندازهٔ هدر `/notifications` شد و نام به رنگ تم درآمد (Nov 2026).**

- **اندازه (از `notifications-chat.tsx`):** نام `text-base font-bold`، شعار `text-xs` با `--sf-ink` در ۵۰٪؛ بدون `leading-tight` (فاصلهٔ خطوط همان Line-height پیش‌فرض Tailwind است). فاصلهٔ لوگو و متن `gap-3`.
- **رنگ:** نام «سرای فرش سَقَطچی» با `--color-primary` (رنگ تم سایت).
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۶۸) Build ✅ (Env ساختگی). **NOT VERIFIED:** ظاهر روی گوشی واقعی.

---

**آخرین کار: کنار لوگوی هدر موبایل نام «سرای فرش سَقَطچی» و زیر آن شعار «انتخاب از شما، اعتماد از ما» اضافه شد (Nov 2026).**

- **فایل:** فقط `mobile-top-bar.tsx`. لوگو و دو خط متن داخل یک `Link` به `/` هستند؛ نام ۱۵px بولد (`--sf-ink`) و شعار ۱۱px خاکستری، هر دو `truncate` تا روی گوشی‌های باریک آیکون‌ها را جابه‌جا نکنند.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۶۸) Build ✅ (Env ساختگی). **NOT VERIFIED:** ظاهر روی گوشی واقعی، به‌ویژه عرض ۳۶۰px و کمتر.

---

**آخرین کار: لوگوی جدید (مارپیچ سفید روی بنفش) جایگزین Badge «فس» در هدر موبایل و آیکون‌های PWA/Favicon شد (Nov 2026).**

- **هدر:** `mobile-top-bar.tsx` به‌جای Badge متنی «فس»، تصویر `/icons/icon-192.png?v=3` را در دایرهٔ ۴۴px نشان می‌دهد (`next/image` با `unoptimized`). Desktop Header جداگانه‌ای با Logo در کد نیست.
- **آیکون‌ها:** `public/icons/icon-192.png`، `icon-512.png` (گوشه‌گرد شفاف)، `icon-512-maskable.png` و `apple-touch-icon.png` (تمام‌قاب) و `src/app/favicon.ico` (۱۶/۳۲/۴۸، باید RGBA باشد وگرنه Build شکست می‌خورد) از فایل جدید ساخته شدند.
- **Cache:** `?v=2` → `?v=3` در `manifest.ts` و `layout.tsx`؛ `STATIC_CACHE` در `public/sw.js` از `sf-static-v2` به `v3`. برای تغییر بعدی، هر دو را بالا ببرید.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۶۸ موفق، ۳ Skip) Build ✅ (Env ساختگی). **NOT VERIFIED:** نمایش واقعی روی گوشی؛ روی Android آیکون برنامهٔ نصب‌شده با تأخیر عوض می‌شود.

---

**آخرین کار: Phase 2.2A.4 — رفع Starvation صف Cron آشتی‌سازی TopUp (M-1، Nov 2026).**

- **علت:** `processTopupCallback` برای سپهر بدون `callbackData` قبل از Claim برمی‌گردد، پس `lastReconcileAt` سپهر هرگز پر نمی‌شد و آن رکوردها (`lastReconcileAt: null`) همیشه اول صف می‌ماندند. ۲۰ TopUp رهاشدهٔ سپهر سهمیهٔ Batch را کامل می‌گرفت و زرین‌پال هرگز بررسی نمی‌شد. روی کد قبلی بازتولید شد (تست: ۲۰ رکورد سپهر انتخاب، ۰ رکورد زرین‌پال).
- **اصلاح (تصمیم تأییدشدهٔ کاربر):** در `reconcile-topups.ts` فیلتر `provider: { $in: ["zarinpal", null] }` به Query انتخاب صف اضافه شد (فهرست مجاز؛ `null` = رکوردهای قدیمی بدون فیلد). فیلتر هنگام انتخاب است، نه بعد از `limit`. Schema، Index، `processTopupCallback`، Verify و Idempotency دست‌نخورده‌اند. رکوردهای سپهر Verify/Credit/تغییر وضعیت نمی‌شوند و Cron/Retry اختصاصی برای آن‌ها ساخته نشد.
- **بدون تغییر (آگاهانه):** مرحلهٔ ۱ همان تابع (`updateMany`) هنوز رکوردهای `pending` قدیمی‌تر از ۴۸ ساعت را برای همهٔ Providerها (از جمله سپهر) فقط `needsManualReview` علامت می‌زند؛ وضعیت عوض نمی‌شود. این رفتار قبلی است و در این فاز تغییر نکرد.
- **تست:** ۵ تست جدید در `reconcile-topups.test.ts` (Fake Store شرط `provider` را از خود Query می‌خواند). Lint ✅ Typecheck ✅ `npm test` ✅ (۹۶۸ موفق، ۳ Skip) Build ✅ (Env ساختگی). **Integration واقعی (Phase 2.2A.4.1): VERIFIED** — `src/test/integration/reconcile-topups.itest.ts` (۱۰ تست) روی `mongod` 8.0.23 (بیلد conda-forge، نه باینری رسمی MongoDB Inc.)، Replica Set تک‌گره `rs0`، DB `carpet_integration_test` اجرا شد؛ همهٔ ۵ فایل Integration (۳۲ تست) سبز. `$in:["zarinpal",null]` رکورد `provider: null` و نبودِ فیلد را می‌گیرد و `sepehr` را نه. با حذف فیلتر، ۴ تست شکست می‌خورند (Starvation: ۲۰ رکورد انتخاب‌شده). Query از Index موجود `status_1_lastReconcileAt_1_createdAt_1` استفاده می‌کند. تست‌ها «اکنون» ساختگی (سال ۲۰۰۰) می‌دهند تا از رکوردهای غیرمرتبط ایزوله باشند. **تأیید دوم روی ویندوز (توسط کاربر، `7c4a075`):** `mongod` محلی ویندوز با Replica Set `rs0` روی پورت ۲۷۰۱۸ ← `reconcile-topups.itest.ts` ۱۰/۱۰ و `npm run test:integration` ۵ فایل، ۳۲/۳۲ سبز (نسخهٔ mongod در گزارش نیامد). **نکتهٔ محیط:** سرویس ویندوز `MongoDB` پورت ۲۷۰۱۷ را بدون `--replSet` می‌گیرد و `beforeAll` تست‌ها بعد از ۳۰ ثانیه Timeout می‌شود؛ MongoDB تستی را روی پورت دیگر (مثلاً ۲۷۰۱۸) با `--dbpath` جدا اجرا کنید و `MONGODB_URI` در `.env.test.local` را هم‌پورت کنید. **NOT VERIFIED:** MongoDB Atlas و باینری رسمی MongoDB Inc. در محیط من.

---

**قبلاً: Adapter سپهر مطابق نمونهٔ رسمی PHP (`ipg_tester`) بازنویسی شد (Nov 2026).**

- **علت:** Adapter اولیه از روی PDF نسخه 4.0.2 نوشته شده بود و با نمونهٔ رسمی تفاوت داشت: آدرس، قالب بدنه و روش رفتن به درگاه.
- **اکنون (مطابق نمونه):** GetToken = POST فرم‌کدشده (`application/x-www-form-urlencoded`: `Amount`، `callbackURL`، `InvoiceID`، `TerminalID`، `Payload`) به `https://mabna.shaparak.ir:8081/V1/PeymentApi/GetToken`؛ پاسخ `Status` (۰ = موفق، عدد یا رشته) + `Accesstoken`. رفتن به درگاه = **POST** فرم (`TerminalID` + `token`) به `https://mabna.shaparak.ir:8080/pay` — با Route داخلی جدید `GET /api/v1/payments/redirect/sepehr?token=` که صفحهٔ فرم خودکار برمی‌گرداند (`buildPaymentUrl` به همین Route اشاره می‌کند). Advice = POST فرم (`digitalreceipt` + `Tid`) به `.../V1/PeymentApi/Advice`؛ `Status=Ok` و `ReturnId` = مبلغ ریال.
- **Env:** `SEPEHR_BASE_URL` (پیش‌فرض `https://mabna.shaparak.ir:8081`) و `SEPEHR_PAY_URL` (پیش‌فرض `https://mabna.shaparak.ir:8080/pay`) اختیاری‌اند.
- **عیب‌یابی:** شکست GetToken/Advice (کد/HTTP/خطای شبکه، بدون Token و رسید) در لاگ Vercel با پیشوند `[sepehr]` ثبت می‌شود.
- **حذف شد:** ارسال `CellNumber`/JSON و `AdviceWithInvoicId` (در نمونه نیست). تطبیق فاکتور هنوز سمت ما با `invoiceid` ↔ `Payment.authority` انجام می‌شود.
- **تست:** Typecheck ✅ ESLint ✅ `npm test` ✅ (۹۶۳) Build ✅ (Env ساختگی). **NOT VERIFIED:** تماس واقعی با سپهر. سپهر فقط IP ثبت‌شده را می‌پذیرد و Vercel IP ثابت ندارد؛ اگر لاگ `[sepehr] GetToken` با کد `-2/-5` یا خطای شبکه (`ETIMEDOUT`/`ECONNREFUSED`) آمد، مشکل IP/پورت ۸۰۸۱ است، نه کد. نمونهٔ PHP اعتبار TLS را خاموش می‌کند؛ ما نکرده‌ایم (اگر خطای گواهی دیده شد، گزارش شود).

---

**آخرین کار: رفع باگ «لینک پرداخت به زرین‌پال می‌رفت با وجود PAYMENT_GATEWAY=sepehr» (Nov 2026).**

- **علت:** در `initiate-order-payment.ts` یک Payment باز (`pending/processing`) با `provider=zarinpal` همیشه دوباره استفاده می‌شد (شرط `openGateway.id === "zarinpal"` بدون محدودیت زمان و بدون مقایسه با درگاه فعال). سفارش‌هایی که قبل از تغییر درگاه Payment باز داشتند (مثل #10007) به Authority قدیمی و منقضی زرین‌پال می‌رفتند («شناسه پرداخت منقضی شده است»).
- **اصلاح:** استفاده مجدد فقط وقتی مجاز است که درگاه Payment باز = درگاه فعال فعلی **و** سن آن < ۱۰ دقیقه (`GATEWAY_TOKEN_REUSE_TTL_MS`) باشد؛ برای همهٔ درگاه‌ها (زرین‌پال هم). Payment قدیمی `pending` می‌ماند (Callback دیررس هنوز Verify می‌شود) و Payment تازه ساخته می‌شود. ۲ تست جدید.
- **تست:** Typecheck ✅ ESLint ✅ `npm test` ✅ (۹۶۰) Build ✅ (Env ساختگی). **NOT VERIFIED:** تست واقعی روی Vercel/سپهر (IP ثابت سرور و Callback).

---

**آخرین کار: آیکون PWA (آیکون نصب روی گوشی) با طرح جدید کاربر (چهرهٔ سفیدخط روی بنفش `#5203cd`) جایگزین شد.**

- **فایل‌ها:** `public/icons/icon-192.png`، `icon-512.png` (گوشه‌های گرد شفاف)، `icon-512-maskable.png` (تمام‌قاب، طرح ۷۰٪ مرکز برای Safe Zone)، `apple-touch-icon.png` (۱۸۰px، تمام‌قاب و بدون شفافیت)، و `src/app/favicon.ico`. گوشه‌های مشکی فایل اصلی با تشخیص ناحیهٔ تیرهٔ متصل به گوشه‌ها حذف شد.
- **Cache:** نام فایل‌ها عوض نشد. برای باطل‌کردن Cache: `?v=2` به آدرس آیکون‌ها در `manifest.ts` و `layout.tsx` اضافه شد و `STATIC_CACHE` در `public/sw.js` از `sf-static-v1` به `v2` رفت (SW قدیمی `/icons/` را Cache-First نگه می‌داشت). برای تغییر بعدی آیکون، `v` و نام Cache را بالا ببرید.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۱۶) Build ✅ (Env ساختگی). **NOT VERIFIED:** نمایش واقعی روی گوشی. روی Android/Chrome آیکون برنامهٔ **قبلاً نصب‌شده** ممکن است با تأخیر عوض شود؛ برای دیدن فوری، برنامه را حذف و دوباره نصب کنید. iOS آیکون را هنگام «افزودن به صفحهٔ اصلی» می‌گیرد.

---

**آخرین کار: پس‌زمینهٔ `/notifications` با طرح «ورزشی» جایگزین شد (برای مقایسه؛ طرح‌های قبلی در Commitهای `034ce67` فضایی و `29db8a3` باغ‌وحش).** فقط `public/images/notifications-chat-bg.jpg` عوض شد. **NOT VERIFIED:** ظاهر روی گوشی واقعی.

---

**آخرین کار: پس‌زمینهٔ `/notifications` برای مقایسه با طرح «فضایی» (سیاره/فضانورد) جایگزین شد (طرح باغ‌وحش قبلی در Commit `29db8a3` است).** فقط `public/images/notifications-chat-bg.jpg` عوض شد. **NOT VERIFIED:** ظاهر روی گوشی واقعی.

---

**آخرین کار: پس‌زمینهٔ صفحهٔ `/notifications` با طرح جدید (باغ‌وحش، گرادیان بنفش) عوض شد.** فقط فایل `public/images/notifications-chat-bg.jpg` (JPEG، کیفیت ۹۰) و رنگ Fallback (`#a9aef5`) در `notifications-chat.tsx` تغییر کرد. **NOT VERIFIED:** ظاهر روی گوشی واقعی و خوانایی حباب‌ها روی پس‌زمینهٔ جدید.

---

**آخرین کار: اصلاح لنگر Tap در گالری صفحه محصول (`ProductImageGallery`).**

- **باگ:** با Tap روی تصویر سمت راست، تصویر سمت چپ (اولین اسلاید دیده‌شده) بزرگ/کوچک می‌شد. علت: موقعیت Track همیشه از روی «اندیس اسلاید اول» محاسبه می‌شد، نه اسلاید Tap‌شده.
- **اصلاح:** `computeAnchorX(nextZoomed, i)` مرکز اسلاید Tap‌شده را حین تغییر اندازه ثابت نگه می‌دارد (با Clamp به قاب و حد Scroll) و در `anchorX` ذخیره می‌شود؛ افکت موقعیت از `anchorX ?? -min(index*step, maxScroll)` استفاده می‌کند. `toggleZoomed(tappedIndex)` برای Tap و صفحه‌کلید. شروع Swipe از موقعیت واقعی (`x.get() - info.offset.x`) محاسبه می‌شود و `anchorX` را پاک می‌کند. ریست با اسکرول صفحه به اسلاید نزدیک‌ترین مرکز قاب لنگر می‌اندازد.
- **تست:** Playwright (۳۹۰px، لمسی): اسلاید راست Tap شد، کامل در دید ماند و بعد از کوچک‌شدن هم‌جا ماند؛ بدون خطای Console. Lint ✅ Typecheck ✅ `npm test` ✅ Build ✅ (Env ساختگی). **NOT VERIFIED:** گوشی واقعی.

---

**آخرین کار: بازطراحی بصری `ProductAmazingOfferBanner` (برچسب «پیشنهاد شگفت‌انگیز» + تایمر صفحه محصول) — Outline گرادینتی.**

- **نسخهٔ نهایی (بازخورد: نسخهٔ توپر خوشایند نبود، Outline بهتر؛ قاب تایمر حذف شود):** حاشیهٔ گرادینتی `#be123c → #f43f5e → #fb923c` (`border-2 border-transparent` + `background` دوتایی `padding-box`/`border-box`) روی زمینهٔ بسیار روشن `#fff1f2 → #fff7ed`؛ برچسب و تایمر رنگ `--sf-cherry`؛ تایمر **بدون هیچ قاب/Pill**؛ آیکون با تپش ملایم (`.sf-offer-pulse`، با `prefers-reduced-motion` غیرفعال). نسخهٔ توپر/Shimmer/شیشه‌ای حذف شد. منطق/Props/`useOfferTimer` بدون تغییر.
- تست: Lint ✅ Typecheck ✅ `npm test` ✅ (۹۱۶) Build ✅ (Env ساختگی). **NOT VERIFIED:** ظاهر واقعی روی گوشی/Vercel.

---

**آخرین کار: گالری تصاویر صفحه محصول (`ProductImageGallery`) از صفر با framer-motion بازنویسی شد (فاز ۱: فقط اسلایدر ساده).**

- **حذف شد:** گالری قبلی (Focus مشترک، Pinch-Zoom/Pan، انیمیشن اسکرول دستی) و فایل‌های `lib/storefront/product-gallery-math.ts` + تست آن. **هر توضیح قدیمی گالری پایین‌تر در این سند (Focus/Pinch/`product-gallery-math`) منسوخ است.**
- **جدید:** `product-image-gallery.tsx` — `motion.div` با `drag="x"`، Snap به نزدیک‌ترین تصویر با `spring` (Swipe سریع یا ≥۴۰px = اسلاید بعدی/قبلی)، `useReducedMotion` رعایت می‌شود. نسبت `aspect-[3/4]`، عرض هر اسلاید ۶۰٪ کانتینر، `gap` ۱۲px، `dir="ltr"` (تصویر اول سمت چپ) همان قبلی است. تک‌تصویر: وسط‌چین و بدون Drag. Placeholder `animate-pulse` تا لود تصویر حفظ شد. نوع `ProductGalleryImage` و Props بدون تغییر (`get-product-detail.ts`/`page.tsx` دست‌نخورده).
- **اصلاح بعدی:** (۱) بعد از آخرین اسلاید فضای خالی نمی‌ماند: حد Scroll = `کل عرض محتوا − عرض کانتینر` (`maxScroll`) و `dragConstraints`/هدف Snap با آن Clamp می‌شود. (۲) کلیک (`onTap`، فقط وقتی Drag نبوده) روی هر تصویر همهٔ اسلایدها را ۴۰٪ بزرگ‌تر می‌کند (عرض ۶۰٪ → ۸۴٪، ارتفاع با `aspect-[3/4]` دنبال می‌شود)، کلیک دوباره برمی‌گرداند. عرض و جابه‌جایی با یک Transition مشترک (۰.۵ثانیه، `[0.22,1,0.36,1]`) هم‌زمان نرم حرکت می‌کنند؛ `useReducedMotion` رعایت می‌شود.
- **اصلاح سوم:** (۱) نویز/تکه‌تکه‌شدن گوشهٔ تصویر هنگام کشیدن بعد از آخرین اسلاید (علت **فرض‌شده**، نه تأییدشده: ناحیهٔ Elastic بیرون از انتها) با `dragElastic={0}` حذف شد؛ دیگر بیرون از انتها کشیده نمی‌شود. (۲) اسکرول رو‌به‌پایین صفحه (≥۴px، با `getScrollTarget`/`getScrollTop` از `scroll-container.ts`) بزرگ‌نمایی و زوم را با همان انیمیشن نرم ۰.۵ثانیه به حالت اول برمی‌گرداند. (۳) وقتی تصاویر بزرگ شده‌اند: Pinch با دو انگشت (۱× تا ۳×) و Pan با یک انگشت داخل تصویر (`translate()` + `scale()` روی `<Image>`، Clamp به لبه‌ها)؛ حین زوم، Drag افقی اسلایدر غیرفعال است؛ Tap بعد از یک Pinch/Pan واقعی نادیده گرفته می‌شود (پرچم `didGestureRef`، فقط حین حرکت Pinch/Pan ست و با لمس تازه پاک می‌شود)؛ **باگ رفع‌شده:** نسخهٔ اول با تایمر ۳۵۰ms و ثبت زمان در هر `touchend` باعث می‌شد Tap دوم (برگرداندن بزرگ‌نمایی) نادیده گرفته شود (علت محتمل، روی دستگاه تأیید نشده)؛ `touch-action: none` فقط روی تصویر زوم‌شده/حین ژست. 
- **TODO (فاز بعد، به دستور کاربر):** بقیه انیمیشن‌ها (مثلاً Dot Indicator، افکت‌های ورود).
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ (۹۱۶ موفق، ۳ Skip) Build ✅ (Env ساختگی). **NOT VERIFIED:** حس Drag/Pinch روی گوشی واقعی، رفع واقعی نویز، رفتار Pinch در برابر Scroll عمودی صفحه روی مرورگرهای مختلف؛ بررسی بصری؛ تست خودکار UI نداریم.

---

**آخرین کار: سه اصلاح ظاهری (بازخورد کاربر):** نقطهٔ سبد کوچک‌تر شد (`size-1.5`، حلقهٔ `1.5px`)؛ زمینهٔ بنر شگفت‌انگیز صفحهٔ محصول از سفید به رز بسیار کم‌رنگ (`#fff5f6`) با همان حاشیهٔ گرادینتی تغییر کرد؛ Chip برند دوباره پس‌زمینهٔ `--color-primary-soft` دارد (کنار حاشیهٔ Outline لاجوردی؛ حذف پس‌زمینه اشتباه بود). Lint ✅ Typecheck ✅ `npm test` ✅ Build ✅.

---

**آخرین کار: سه اصلاح Storefront (بازخورد کاربر): پاپ‌آپ اعلان‌ها، نقطهٔ سبد، رنگ بنر شگفت‌انگیز.**

- **پاپ‌آپ اعلان‌ها (`notification-bell.tsx`):** همچنان ۵ اعلان (`POPUP_LIMIT`) می‌گیرد، ولی ارتفاع لیست دقیقاً اندازهٔ **سه اعلان اول** است (`POPUP_VISIBLE_ITEMS = 3`؛ ارتفاع از اندازه‌گیری واقعی `li`ها با `useLayoutEffect` + `ResizeObserver`، چون ارتفاع اعلان‌ها یکسان نیست) و ۲ تای بعدی با اسکرول دیده می‌شوند؛ نوار اسکرول پنهان است (`scrollbar-width: none` + `::-webkit-scrollbar`).
- **نقطهٔ سبد (`mobile-bottom-bar.tsx`):** نشان عددی حذف شد؛ فقط یک **نقطهٔ لاجوردی تم** (`--color-primary`) دقیقاً بالای آیکون سبد (وسط‌چین) وقتی سبد حداقل یک ردیف دارد. انیمیشن با framer-motion: ورود `spring` (بزرگ‌شدن از صفر)، خروج با کوچک‌شدن (`AnimatePresence`)، و حلقهٔ Ping آرام و تکرارشونده؛ `useReducedMotion` رعایت می‌شود.
- **بنر شگفت‌انگیز (`product-amazing-offer-banner.tsx`):** رنگ‌ها هم‌رنگ دکمهٔ «مشاهده جزئیات سفارش» اعلان لغوشده: حاشیهٔ گرادینتی `#fb7185 → #ef4444` روی زمینهٔ سفید، متن/تایمر گرادینتی `rose-500 → red-600`، آیکون `rose-500`. هیچ نارنجی/زردی نمانده (بازخورد کاربر: ترکیب زرد و قرمز خوشایند نیست).
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ Build ✅ (Env ساختگی). بررسی بصری با Chrome Headless (پاسخ‌های API شبیه‌سازی‌شده) روی صفحهٔ پیش‌نمایش موقت (حذف شد): ارتفاع پاپ‌آپ = ۳ اعلان (۲۸۴px از ۴۸۱px محتوا)، بنر و نقطه درست. **NOT VERIFIED:** با اعلان‌ها/سبد واقعی و روی گوشی؛ نشانهٔ اسکرول‌پذیری پاپ‌آپ (چون نوار پنهان است، فقط با لمس مشخص می‌شود).

---

**آخرین کار: سه اصلاح Storefront (بازخورد کاربر): Chip برند Outline، متن «ضمانت اصل بودن»، نشان سبد در Bottom Bar.**

- **Chip برند (صفحه محصول):** `product-info-header.tsx` ← Outline لاجوردی تم (`border border-[var(--color-primary)]`، بدون پس‌زمینه). Chipهای دسته‌بندی `border-transparent` گرفتند تا ارتفاع هر دو یکسان بماند.
- **`FeaturesRow`:** عنوان «اصالت اصل بودن» ← «ضمانت اصل بودن».
- **نشان سبد (`mobile-bottom-bar.tsx`):** قبلاً `cartItemCount = 0` ثابت بود. حالا `useCartCount` از Endpoint جدید و سبک `GET /api/v1/cart/count` (فقط خواندن `Cart.items.length`؛ بدون `recalculateCart`/`save`/ساخت سبد؛ Guest ← ۴۰۱ ← نشان نمایش داده نمی‌شود) می‌خواند. **شمارش = تعداد ردیف‌های سبد** (نه جمع تعداد). با هر تغییر مسیر دوباره خوانده می‌شود (افزودن/حذف فقط در صفحهٔ محصول/سبد انجام می‌شود که Bottom Bar در آن‌ها پنهان است). نشان قرمز `--sf-cherry` با حلقهٔ سفید و عدد فارسی؛ سبد خالی ← بدون نشان.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ Build ✅ (Env ساختگی). بررسی بصری با Chrome Headless (پاسخ `count` شبیه‌سازی‌شده، ۳ و ۰) روی صفحهٔ پیش‌نمایش موقت (حذف شد). **NOT VERIFIED:** Endpoint `count` با Mongo/ورود واقعی؛ تست خودکار برای آن نداریم (DB-touching).

---

**آخرین کار: `HeroSlider` با framer-motion — افکت «محو بالا، آمدن پایین» (نسخهٔ سوم؛ نسخهٔ ورق‌خوردن/چرخش به درخواست کاربر کامل حذف شد).**

- **وابستگی:** `framer-motion` (`^14.9.0`). همهٔ انیمیشن‌های `hero-slider.tsx` فقط با `motion.*` است؛ بدون CSS transition دستی و بدون Touch Handler دستی.
- **افکت:** اسلایدها `absolute` روی هم. هنگام تعویض، اسلاید بالایی هنگام رفتن **به جلو** ۳۰ درجه پادساعت‌گرد (`rotate: -30`) می‌چرخد و ۳۰px به چپ می‌رود؛ **به عقب** (نقطهٔ قبلی/Swipe راست) دقیقاً برعکس (+۳۰ درجه، ۳۰px به راست)، هم‌زمان با محو (`opacity → 0`، ۰.۵ثانیه). `transform-origin: right calc(100% + 100px)` یعنی لبهٔ راست و ۱۰۰px **پایین‌تر از خود تصویر** (بازخورد کاربر؛ `custom={direction}`؛ `EXIT_ROTATE_DEG`/`EXIT_TRANSLATE_X_PX`)؛ اسلاید زیرین (کمی پایین‌تر، کوچک‌تر، Blur) بالا می‌آید و بزرگ/واضح می‌شود. حالت‌ها با `variants`: `active`/`exiting`/`upcoming`/`hidden` از `index` و `exitingIndex` (بعد از پایان محو، `onAnimationComplete` آن را پاک می‌کند). عنوان/زیرعنوان/دکمه با `staggerChildren` وارد می‌شوند.
- **ژست:** Swipe با `onPanStart/onPan/onPanEnd` (فقط تشخیص؛ هیچ جابه‌جایی؛ `touch-pan-y`)؛ کلیک بعد از Swipe لغو می‌شود؛ Autoplay (۵ثانیه) در حین ژست متوقف و با هر تغییر ریست می‌شود. نقطه‌ها: عرض با `spring`، رنگ با `opacity`. `initial={false}` برای Render سرور؛ `useReducedMotion` رعایت می‌شود.
- **بدون تغییر:** Props/نوع `HeroBannerSlide`، `page.tsx`، مدل/API بنر، ابعاد.
- **تست:** Lint ✅ Typecheck ✅ `npm test` ✅ Build ✅ (Env ساختگی). بررسی با Chrome Headless روی صفحهٔ پیش‌نمایش موقت (حذف شد): موقعیت اسلاید بالا حین محو ثابت، اسلاید زیرین بالا می‌آید، Swipe بدون Navigation، بدون خطای Console. **NOT VERIFIED:** حس حرکت روی گوشی واقعی، اثر روی LCP/Bundle.

---

**آخرین کار: بازطراحی صفحه `/notifications` به سبک چت پیام‌رسان (Storefront).**

- **UI:** `notifications-chat.tsx` (Client) + `notification-bubble.tsx` + `notification-cards.tsx` + `notification-actions.tsx`. قدیمی‌ترین بالا، جدیدترین پایین؛ جداکنندهٔ روز («امروز/دیروز/۷ آبان»)، ساعت هر پیام (Asia/Tehran)، تیک تکی = دیده‌نشده و تیک دوتایی آبی = دیده‌شده (فقط کاربر واردشده؛ Guest تیک ندارد). **چیدمان (بازخورد کاربر):** حباب‌ها سمت چپ (`self-end` در RTL)؛ برچسب نوع (سیستم/سفارش/...) پررنگ و به رنگ تم (`--color-primary`) بالای حباب؛ تصویر بعد از آن؛ **عنوان اعلان زیر تصویر** (بدون تصویر بالای متن) و آن هم به رنگ تم؛ دکمهٔ بازگشت هدر سمت چپ (`ArrowLeft`)؛ ردیف پایین حباب سمت راست با ترتیب «تیک، ساعت»؛ تصویر با فاصلهٔ ۴px از لبهٔ حباب و `rounded-[6px]`. پس‌زمینه `public/images/notifications-chat-bg.jpg` = **فایل اصلی کاربر بدون Resize** (طرح ورزشی بنفش؛ قبلاً فضایی `034ce67` و باغ‌وحش `29db8a3`) با `next/image` + `unoptimized` (نسخهٔ ۹۰۰px اولیه روی موبایل زوم و تار بود) و لایهٔ `fixed` (روی دسکتاپ نسبت به قاب موبایل).
- **رفتار:** با ورود، اسکرول به اولین پیام خوانده‌نشده (با جداکنندهٔ «N پیام خوانده‌نشده») وگرنه انتهای چت؛ ۱.۵ ثانیه بعد `PATCH /notifications/read-all` و تیک‌ها دوتایی می‌شوند (جداکننده تا پایان بازدید می‌ماند). «پیام‌های قدیمی‌تر» با `GET /notifications?view=chat&page=` و حفظ موقعیت اسکرول. `?page=` قدیمی صفحه حذف شد. Pagination سمت سرور فقط صفحه ۱ را می‌خواند.
- **کارت‌ها:** سفارش ← کارت خلاصه (شماره + Badge وضعیت یا «پرداخت موفق/ناموفق») + دکمهٔ «مشاهده جزئیات سفارش». کد تخفیف ← کارت (کد، عمومی/اختصاصی از `audience`، درصد، سقف، حداقل سفارش، اعتبار تا، زمان باقی‌مانده) + دکمهٔ «کپی کد تخفیف» (منقضی ← خاکستری و غیرفعال). سایر اعلان‌ها با `link` ← دکمه با برچسب بر اساس نوع (`notificationLinkLabel`). **دکمه‌ها (بازخورد کاربر):** حاشیهٔ گرادینتی همهٔ دکمه‌ها با یک المان واحد ساخته می‌شود (`border-2 border-transparent` + `background: linear-gradient(fill) padding-box, linear-gradient(...) border-box` در `gradientBorderStyle`)؛ Wrapper گرادینتی با `p-[1.5px]` حذف شد چون حاشیه خراب/بریده دیده می‌شد. «کپی کد تخفیف» = Outline گرادینت؛ با کلیک **هم حاشیه هم متن** سبز می‌شوند (۱.۸ ثانیه) و برمی‌گردند؛ منقضی = خاکستری؛ دکمهٔ لینک اعلان سفارش = کوچک (`min-h-8`، `text-xs`) با حاشیهٔ گرادینت به رنگ وضعیت (`orderToneFor`: pending کهربایی، confirmed/processing/ready آبی، shipped فیروزه‌ای، delivered سبز، cancelled/returned قرمز؛ پرداخت موفق سبز/ناموفق قرمز)؛ دکمهٔ لینک سایر اعلان‌ها = کوچک (`min-h-9`، `text-xs`) Outline لاجوردی تم با `--color-primary-soft`. کارت سفارش زیر شماره، عنوان «وضعیت سفارش/پرداخت» + Badge را نشان می‌دهد؛ برای اعلان‌های سفارش قدیمی (`meta=null`) شماره/وضعیت هنگام خروجی از عنوان+متن Snapshot بازسازی می‌شود (`inferLegacyOrderMeta`، بدون حدس و بدون تغییر داده ذخیره‌شده). **عرض همهٔ حباب‌ها ثابت** `w-[min(288px,100%)]`.
- **Backend (افزایشی):** فیلد `Notification.meta` (`Mixed`، پیش‌فرض `null`؛ نوع `NotificationMeta` در `constants.ts`: `order{orderNumber,status?,payment?}` / `coupon{code,discountPercentage,maxDiscountAmount,minOrderAmount,expiresAt(ISO)}`) توسط `events.ts` پر می‌شود. `listVisibleNotificationsDetailed` (متن کامل + `meta` + `generatedAt`) و پارامتر `?view=chat` روی `GET /api/v1/notifications` (پیش‌فرض بدون تغییر؛ پاپ‌آپ Bell دست‌نخورده). `stripCouponLines` خطوط تکراری کد را از متن حذف می‌کند.
- **اعلان‌های قدیمی:** `meta = null` ← حباب متنی عادی + دکمهٔ لینک (کارت ساخته نمی‌شود؛ بدون Backfill).
- **تست:** `chat-format.test.ts` (جدید) + تست‌های `events/templates/service/api` گسترش یافت. Lint ✅ Typecheck ✅ `npm test` ✅ Build ✅ (Env ساختگی). بررسی بصری با Chrome Headless روی صفحهٔ پیش‌نمایش موقت (حذف شد) در ۳۶۰/۳۹۰/۷۶۸/۱۲۸۰px: بدون Overflow افقی. **NOT VERIFIED:** با Mongo/ورود واقعی (تیک‌ها، جداکنندهٔ خوانده‌نشده، `read-all`، «قدیمی‌تر») و تصویر شاخص Cloudinary؛ تست UI خودکار نداریم.
- **TODO:** صفحهٔ `/notifications/[id]` و `NotificationItem` (پاپ‌آپ Bell) بدون تغییر ماندند.

---

**آخرین کار: Idempotency و قفل شروع پرداخت سفارش (`initiate-order-payment.ts`) — کد نوشته شد؛ تست Mongo واقعی NOT VERIFIED (اجرای کاربر لازم است).**

- **علت:** کسر/استرداد کیف پول در شروع پرداخت بدون کلید بود؛ دو شروع هم‌زمان برای یک سفارش دو بار کیف پول را کسر و دو Authority می‌ساختند (Reuse Payment باز غیر اتمیک)؛ `alreadyPaid` فقط `amount` را جمع می‌کرد، پس سفارش ترکیبی کاملاً پرداخت‌شده دوباره قابل پرداخت بود.
- **قفل:** Claim اتمیک روی `Order` (`paymentInitiationToken`، `paymentInitiationStartedAt`، `paymentInitiationPaymentId`؛ فیلدهای افزایشی، بدون Index). TTL ۲ دقیقه (فقط Heuristic). درخواست هم‌زمان دیگر ← ۴۰۹. Claim فقط توسط مالک Token آزاد می‌شود (`finally`).
- **کلیدها (`lib/payment/payment-keys.ts`):** کسر `payment-wallet-debit:<paymentId>`؛ استرداد `payment-refund:<paymentId>` (همان کلید Callback درگاه؛ یک Payment فقط یک استرداد). `paymentId` قبل از کار مالی ساخته و روی Claim ثبت می‌شود و با همان `_id` در `Payment.create` استفاده می‌شود.
- **بازیابی کرش:** Claim کهنه‌ای که تصاحب می‌شود، اگر Payment آن `paymentId` وجود ندارد ولی کسر اعمال شده، با کلید استرداد برمی‌گرداند (`isWalletOperationApplied` در `wallet-service.ts`).
- **اصلاح `alreadyPaid`:** جمع `amount + walletAmount` Paymentهای `paid`.
- **شکست‌ها:** رد درگاه، Exception درگاه یا شکست `Payment.create` ← استرداد سهم کیف پول با کلید یکتا. تغییر هم‌زمان موجودی کیف پول ← ۴۰۹ (قبلاً خطای خام). `authority` پرداخت کامل از کیف پول: `wallet-<paymentId>`.
- **تست:** ۱۰ تست واحد جدید (Fake Store) در `initiate-order-payment.test.ts`؛ `src/test/integration/initiate-payment.itest.ts` (۵ تست Mongo واقعی: ۱۰ شروع هم‌زمان ← یک Payment/یک درخواست درگاه/یک کسر؛ رد درگاه ← یک استرداد؛ `alreadyPaid` ترکیبی؛ Reuse؛ پرداخت کامل از کیف پول) نوشته شد و **هنوز اجرا نشده**. Lint ✅ Typecheck ✅ `npm test` ✅ (۹۵۳).
- **محدودیت/باز:** Claim کهنه بیش از TTL (کندی درگاه > ۲ دقیقه) می‌تواند دو شروع هم‌زمان ایجاد کند؛ `requestZarinpalPayment` Timeout ندارد (فقط `verify` دارد). Authority ساخته‌شده توسط درگاه که `Payment.create` بعدش شکست بخورد یتیم می‌ماند (پول کیف پول برمی‌گردد). کسر/استرداد در `wallets/[userId]/adjust` و `wallet/withdrawals` هنوز بدون کلید است (خارج از Scope).

---

**آخرین کار: رفع Race ساخت سبد (`getOrCreateCart`) + هشدار Deprecation مانگوس.**

- **علت:** `findOne` سپس `Cart.create` اتمیک نبود؛ دو درخواست هم‌زمان (مثلاً صفحه سبد و API) هر دو «سبد نیست» می‌دیدند و دومی E11000 روی Index یکتای `user_1` می‌گرفت. فرض: علت هم‌زمانی است؛ بازتولید روی Mongo واقعی NOT VERIFIED.
- **اصلاح:** خواندن اول (بدون نوشتن)، سپس `findOneAndUpdate` با `$setOnInsert` + `upsert` + `timestamps: false` (تا `updatedAt` سبد موجود عوض نشود)، و فقط E11000 با `keyPattern.user` گرفته و سبد برنده دوباره خوانده می‌شود. Index یکتا دست‌نخورده. `userId` نامعتبر رد می‌شود.
- **Mongoose 9.9.3:** همه ۲۳ مورد `new: true` (۱۶ فایل، همگی `findOneAndUpdate`) → `returnDocument: "after"`.
- **تست:** `get-or-create-cart.test.ts` (Mock) + `get-or-create-cart.integration.test.ts` (فقط با `CART_INTEGRATION_MONGODB_URI` به DB `carpet_integration_test`؛ وگرنه Skip). هم‌زمانی روی Mongo واقعی **VERIFIED** (اجرای واقعی کاربر، Mongo محلی): ۳ از ۳ تست `get-or-create-cart.integration.test.ts` موفق؛ ۵۰ فراخوانی هم‌زمان ← یک سبد؛ `updatedAt` سبد موجود تغییر نکرد. Atlas NOT VERIFIED.
- **Git:** Commit/Push انجام نشد (دستور صریح کاربر).

---

**زیرساخت تست یکپارچه (Mongo واقعی) اضافه شد:** `vitest.integration.config.mts` + `src/test/integration/` (`guard.ts`، `wallet.itest.ts`). اجرا: `npm run test:integration`. فایل‌ها `*.itest.ts` هستند، پس `npm test` آن‌ها را اجرا نمی‌کند. محافظ: فقط `mongodb://` محلی، دیتابیس دقیقاً `carpet_integration_test`، `replicaSet=rs0`، `ZARINPAL_MODE=sandbox`؛ URI از `.env.test.local` (Commit نمی‌شود). پوشش اولیه: Replica Set، Transaction واقعی، Indexهای یکتا، هم‌زمانی کسر/اعتبار کیف پول. کد اصلی تغییر نکرد. **VERIFIED (اجرای واقعی کاربر، ۱۴۰۵/۰۸/۰۴، Mongo محلی با Replica Set):** ۸ از ۸ تست `wallet.itest.ts` موفق شد: Replica Set، Transaction، Indexهای یکتا، ۱۰ ساخت هم‌زمان کیف پول ← ۱، ۱۰ کسر هم‌زمان ← دقیقاً ۳ موفق، ۱۰ اعتبار با یک کلید ← یک‌بار، تکرار با Session. **NOT VERIFIED:** Atlas، مسیرهای Callback/Reconcile/برداشت روی DB واقعی.

---

**تست یکپارچه گروه ۳ روی Mongo واقعی اجرا شد (۱۴۰۵/۰۸/۰۵ — اجرای واقعی کاربر، Windows، MongoDB 8.2.4، Replica Set محلی `rs0`، DB `carpet_integration_test`، HEAD `3bd8ae8`).**

- **`wallet.itest.ts`: ۸ از ۸ موفق — VERIFIED.**
- **`topup-callback.itest.ts`: ۷ از ۷ موفق — VERIFIED.** ۱۰ Callback شارژ هم‌زمان ← یک اعتبار؛ Callback تکراری ← بدون اعتبار دوباره؛ Verify موقتاً ناموفق ← بدون اعتبار و بدون `failed`؛ Authority نامعتبر ← `error`؛ ۱۰ رد برداشت هم‌زمان ← یک استرداد؛ رد دوباره ← `conflict`؛ تأیید و رد هم‌زمان ← فقط یکی برنده.
- **`order-race.itest.ts`: قبل از اصلاح ۲ از ۲ شکست (ریسک CONFIRMED)؛ بعد از اصلاح `fa2c078` ۲ از ۲ موفق — VERIFIED (اجرای واقعی کاربر، ۱۴۰۵/۰۸/۰۷، Windows، MongoDB 8.2.4 Replica Set).** مجموع `npm run test:integration`: ۳ فایل، ۱۷ از ۱۷ موفق (`order-race` ۲، `topup-callback` ۷، `wallet` ۸). شرح خطای اولیه: (۱) ۱۰ سفارش هم‌زمان برای موجودی ۳ ← موجودی **-۷**؛ (۲) ۸ سفارش هم‌زمان با `perUserLimit=1` ← هر ۸ موفق.
- **اصلاح انجام شد (Commit `fa2c078`) و روی Mongo واقعی VERIFIED شد (Oversell و دور زدن `perUserLimit` بسته شد). NOT VERIFIED: Atlas و ساخت Unique Index جدید در Deploy:**
  - `lib/orders/reserve-stock.ts` (جدید): `updateOne` با `variants: {$elemMatch: {_id, isActive: true, stock: {$gte: quantity}}}` و `modifiedCount === 1`؛ خط ناموفق ← خطوط قبلی همان سفارش برگردانده می‌شوند ← `OrderCreationError` ۴۰۹. `releaseStock` برای جبران.
  - `models/CouponUserUsage.ts` (جدید، Unique Index `{coupon, user}`) + `reserveCouponUserUsage`/`releaseCouponUserUsage` در `redeem-coupon.ts`: شمارنده‌ی اتمیک `count < perUserLimit`؛ ساخت اولیه با `usedBefore` (Redemptionهای قبلی) و E11000 ← تلاش دوباره. شکست ← ۴۰۹.
  - `create-order.ts`: ترتیب رزرو: سقف کلی کد ← سقف هر کاربر ← موجودی؛ شکست هر مرحله یا `Order.create` همه‌ی رزروهای قبلی را برعکس جبران می‌کند (قبلاً موجودی در شکست `Order.create` برنمی‌گشت).
  - **Deploy:** Unique Index جدید `CouponUserUsage` هنگام Deploy ساخته می‌شود؛ شمارنده برای کاربران قدیمی از `CouponRedemption` مقداردهی می‌شود.
  - **تست:** ۱۴ تست واحد جدید (`reserve-stock.test.ts`، `redeem-coupon-user-usage.test.ts`، Fake Store). `order-race.itest.ts` فقط Setup/Cleanup برای مدل جدید گرفت (Assertionها دست‌نخورده).
  - **محدودیت:** لغو سفارش، شمارنده‌ی کاربر یا موجودی را برنمی‌گرداند (رفتار قبلی؛ خارج از Scope). شکست `recordCouponRedemption` (Best-effort) شمارنده را بالا نگه می‌دارد (محافظه‌کارانه).
- **اجرای تست روی Windows:** در PowerShell از `npx.cmd` استفاده شود (`npx.ps1` با Execution Policy مسدود می‌شود). Replica Set: `mongod --replSet rs0 --bind_ip 127.0.0.1 --dbpath C:\mongo-rs0\data` سپس `rs.initiate` در `mongosh`.
- **Discovery (Phase 2.2A.3، ۱۴۰۵/۰۸/۰۵، فقط‌خواندنی):** عبارت «2.2A.3» گزارش رسمی یا Commit ندارد؛ کد آشتی‌سازی TopUp در 2.2A و 2.2A.2 است. روی `3bd8ae8` Lint ✅ Typecheck ✅ `npm test` ✅ (۹۲۹ موفق، ۳ Skip) Build ✅ (با Env ساختگی). `npm audit` روی ماشین کاربر ۱۱ آسیب‌پذیری گزارش داد (۱ Critical، ۷ High، ۳ Moderate) ← برای Phase 10. **NOT VERIFIED:** Atlas؛ مقایسه مبلغ پاسخ درگاه (`zarinpal.ts` فقط مبلغ را می‌فرستد)؛ شرط اتمیک موجودی در Query خط ۱۹۶ `create-order.ts`.
- **باز (تأییدنشده برای پیاده‌سازی):** نمای ادمین `needsManualReview`؛ کلید Idempotency برای تعدیل دستی (`wallets/[userId]/adjust`)، ثبت برداشت (`wallet/withdrawals`) و کسر/استرداد در `initiate-order-payment.ts` (خط ۸۲ و ۱۳۱)؛ رشد `appliedOperationKeys`؛ `alreadyPaid` فقط `amount` را جمع می‌کند؛ Reuse هم‌زمان Payment باز؛ Job آشتی‌سازی Payment سفارش (Phase 3).
- **Git:** این بلوک فقط ثبت مستندات است؛ کد تغییر نکرده است.

---

**آخرین کار: Phase 2.2B — مدیریت امن کدهای تأییدنشده زرین‌پال در Payment سفارش.** این بلوک ریسک «Payment سفارش هنوز همین چهار کد را `failed` می‌کند» را در بلوک 2.2A.2 پایین‌تر می‌بندد.

- **رفتار جدید:** در `process-gateway-callback.ts` کدهای `-50/-51/-53/-54` (معنی رسمی‌شان NOT VERIFIED) دیگر `failed` نمی‌سازند: Payment `pending` می‌ماند، `needsManualReview: true` و `reconciliationNote = manual_review_required: gateway_reported_failure_unconfirmed (code <کد>: <پیام درگاه>)` می‌گیرد، Claim (`processingToken`/`processingStartedAt`) آزاد می‌شود، **سهم کیف پول مسترد نمی‌شود** و **اعلان شکست ارسال نمی‌شود**. صفحه `/payment/result?status=pending` همان پیام موجود را نشان می‌دهد (UI تغییر نکرد).
- **Retry:** Verify واقعی درگاه همچنان تنها مرجع است. Verify موفق بعدی (100/101) از مسیر موفقیت موجود، Payment را `paid` می‌کند و `needsManualReview: false` و `reconciliationNote: null` می‌گذارد (یادداشت `duplicate_payment_order_already_covered` در صورت لزوم مقدم است). اگر Retry باز هم نامشخص باشد (Timeout/شبکه یا همان کد)، Payment `pending` و علامت‌خورده می‌ماند.
- **بدون تغییر:** خطای موقت/Timeout (`retryable: true`) مثل قبل `pending` بدون علامت؛ مسیر موفقیت؛ Claim/Token؛ پاسخ API؛ کلید استرداد `payment-refund:<paymentId>`. مسیر «رد قطعی + استرداد + اعلان شکست» برای هر کد `retryable: false` خارج از چهار کد باقی ماند.
- **تذکر مهم:** در طبقه‌بندی فعلی `zarinpal.ts`، `retryable: false` فقط همین چهار کد است؛ پس با کد واقعی فعلی، مسیر «شکست قطعی + استرداد» عملاً در Production فعال نمی‌شود (فقط اگر کد قطعی تأییدشده‌ای اضافه شود). این عمدی و محافظه‌کارانه است و فقط با تست‌ها (کد ساختگی `-99`) پوشش داده شد. هر کد قطعی جدید فقط با مدرک رسمی اضافه شود.
- **فایل‌ها:** `lib/payment/verify-failure-codes.ts` (جدید، بدون وابستگی به `env`؛ مرجع واحد چهار کد)، `zarinpal.ts` (استفاده از همان مرجع؛ `isRetryableVerifyCode` بدون تغییر رفتار)، `models/Payment.ts` (فیلد افزایشی `needsManualReview`، پیش‌فرض `false`؛ بدون Index جدید)، تست‌ها (`process-gateway-callback.test.ts` + `verify-failure-codes.test.ts`). در تست‌های قدیمی «شکست قطعی»، کد پیش‌فرض از `-53` به `-99` تغییر کرد چون `-53` دیگر شکست قطعی نیست.
- **NOT VERIFIED:** معنی رسمی چهار کد؛ MongoDB/Atlas واقعی و هم‌زمانی روی DB واقعی (تست‌ها Fake Store‌اند، Integration واقعی نیستند)؛ رفتار Production.
- **محدودیت/TODO:** برای رکوردهای `Payment` علامت‌خورده نمای Dashboard و Job آشتی‌سازی وجود ندارد (خارج از Scope)؛ شناسایی دستی: `status: "pending"` و `needsManualReview: true` (Query بدون Index، فعلاً کم‌حجم). پرداختی که کاربر لغو کرده ممکن است یکی از این کدها را بگیرد و `pending` + علامت‌خورده بماند. Job آشتی‌سازی Paymentهای `pending/processing` قدیمی هنوز ساخته نشده (Phase 3).

---

**قبلاً: تأیید اینماد انجام شد.** دامنه با روش «عنوان صفحه» تأیید شد و همه چیزهای موقت (عنوان `۷۰۷۵۷۴۲۴`، فایل `public/70757424.txt`، متاتگ) حذف شدند. عنوان سایت به `فرش سقطچی | فروشگاه تخصصی فرش` برگشت. **نماد اعتماد (اینماد) در `footer.tsx` با کد رسمی جایگزین شد** (۱۴۰۵/۰۷/۲۸): `<a>`+`<img>` ساده با صفات `referrerPolicy="origin"` و `code` (بدون `next/image`، چون کد تأیید باید در HTML بماند)؛ Footer Server Component است پس نماد در پاسخ اولیه سرور هست. نمایش واقعی روی Vercel NOT VERIFIED.

---

**آخرین کار: Phase 2.2A.2 — اصلاح ریسک‌های ممیزی 2.2A.1 (H-1، H-2، M-1، M-2).** این بلوک جایگزین هر ادعای متناقض در بلوک 2.2A پایین‌تر است.

- **H-1 Cron:** `topup-reconcile` از `0 */6 * * *` به `0 3 * * *` (روزانه) تغییر کرد. طبق مستند رسمی Vercel، پلن Hobby فقط Cron حداکثر یک‌بار در روز می‌پذیرد (عبارت پرتکرارتر = خطای Deploy) و دقت اجرا تا حدود ۵۹ دقیقه تأخیر است؛ «Hobby دقت ساعتی» که قبلاً نوشته شده بود اشتباه بود. زمان اجرا تضمین‌شده نیست. Cron اعلان‌ها (`30 6`، `30 7`) دست‌نخورده. پیامد: روی Hobby یک TopUp گیرکرده تا حدود ۲۴ ساعت منتظر Cron می‌ماند؛ Callback کاربر همچنان فوری است. اگر پلن Pro باشد، می‌توان فاصله را کم کرد (تست `vercel-cron-schedule.test.ts` الان فقط «حداکثر یک‌بار در روز» را اجازه می‌دهد؛ برای Pro باید آگاهانه عوض شود). پلن واقعی پروژه **NOT VERIFIED**. `maxDuration = 60` Route با سقف هر سه پلن سازگار است (Hobby/Pro با Fluid compute ≥ 300s)؛ فعال بودن Fluid compute پروژه NOT VERIFIED (حتی در حالت قدیمی Hobby حداکثر ۶۰ ثانیه است).
- **H-2 Callback:** کدهای `-50/-51/-53/-54` هنوز با مستند رسمی تأیید نشده‌اند (NOT VERIFIED؛ صفحه رسمی `errorList` با `ROBOTS_DISALLOWED` قابل دریافت نبود). این کدها **دیگر هرگز `failed` نمی‌سازند** (نه در Callback، نه در Cron). رکورد `pending` می‌ماند با `needsManualReview: true` و `reconciliationNote` (کد و پیام)؛ کاربر به `/wallet/topup/result?status=pending` می‌رود و پیام «پرداخت شما در حال بررسی است… به‌معنی ناموفق بودن نیست» می‌بیند. فقط Verify موفق (100/101) کیف پول را با کلید `topup-credit:<id>` شارژ می‌کند و `needsManualReview`/`reconciliationNote` را پاک می‌کند. پارامتر `mode` از `processTopupCallback` حذف شد (دو مسیر یک رفتار دارند). رکوردهای `failed` قدیمی که قبل از این تغییر ساخته شده‌اند همچنان نهایی‌اند و Cron به آن‌ها دست نمی‌زند. **محدودیت:** شارژ لغوشده توسط کاربر هم ممکن است یکی از این کدها را بگیرد و تا ۴۸ ساعت `pending` + علامت‌خورده بماند (صادقانه‌تر از `failed` اشتباه؛ نمای ادمین هنوز ساخته نشده).
- **M-2 Timeout:** `verifyZarinpalPayment` حالا `AbortSignal.timeout(VERIFY_TIMEOUT_MS = 8000)` دارد (شامل خواندن Body). Timeout = `code 0`، `retryable: true` (نتیجه نامشخص، نه موفق و نه `failed`)؛ پیام جدا برای Timeout. بودجه Cron: شروع Verify تا ۴۰ ثانیه + حداکثر ۸ ثانیه Verify + کار DB < `maxDuration` ۶۰ ثانیه. `requestZarinpalPayment` تغییر نکرد.
- **M-1 صف چرخشی:** فیلدهای افزایشی `WalletTopup.lastReconcileAt` (در Claim ثبت می‌شود)، `reconcileAttempts` (`$inc` در Claim)، `needsManualReview`. صف: `pending` با `lastReconcileAt` خالی یا قدیمی‌تر از `RECONCILE_RETRY_INTERVAL_MS` (۳۰ دقیقه)، یا `processing` کهنه؛ سن بین ۱۰ دقیقه و ۴۸ ساعت؛ مرتب‌سازی `lastReconcileAt` صعودی (هرگز بررسی‌نشده اول) سپس `createdAt`. رکورد تازه‌بررسی‌شده سهمیه ۲۰تایی را اشغال نمی‌کند. رکورد علامت‌خورده با کد تأییدنشده در صف می‌ماند (تا ۴۸ ساعت) و دوباره Verify می‌شود. قدیمی‌تر از ۴۸ ساعت: با یک `updateMany` (بدون مصرف سهمیه) فقط `needsManualReview: true` + `reconciliationNote = manual_review_required: unverified_after_max_age` می‌گیرد؛ هرگز `failed` نمی‌شود و با Callback دیررسیده کاربر هنوز قابل پردازش است. شناسایی دستی: `status: "pending"` و `needsManualReview: true`. رکوردهای قدیمی بدون فیلد جدید: `lastReconcileAt` نبود = `null` = اول صف؛ `needsManualReview` نبود = غیرعلامت‌خورده. ایندکس‌های جدید (هنگام Deploy ساخته می‌شوند): `{status, lastReconcileAt, createdAt}` برای صف؛ Partial `{needsManualReview, createdAt:-1}` فقط برای رکوردهای علامت‌خورده. تأخیر ناخواسته: بعد از Exception یا خطای موقت، رکورد تا ۳۰ دقیقه از Cron بعدی کنار می‌ماند.
- **تست:** مجموع ۹۰۷ تست (Fake Store). تست‌های جدید: چهار کد تأییدنشده ≠ `failed`، Timeout ≠ موفق/ناموفق، Retry بعد از خطا، چرخش/گرسنگی، سقف ۲۰ و ۴۸ ساعت، علامت بررسی دستی، سازگاری Cron با Hobby، Timeout روی Verify. صفحه نتیجه شارژ تست رندر خودکار ندارد (`environment: node`)؛ فقط Redirect Route تست شده و متن صفحه دستی بررسی نشده (NOT VERIFIED). **همه‌ی این‌ها با Fake Store اجرا شده‌اند؛ MongoDB واقعی نبوده.**
- **NOT VERIFIED:** پلن واقعی Vercel؛ معنی رسمی چهار کد؛ رفتار درگاه برای Verify مجدد (101) و Authority پرداخت‌نشده؛ Transaction روی Atlas؛ هم‌زمانی و Unique Index روی Mongo واقعی (از جمله `Wallet.user`)؛ ساخت ایندکس‌های جدید.
- **ریسک باقی‌مانده:** ~~Payment سفارش هنوز همین چهار کد را `failed` می‌کند~~ — در Phase 2.2B بسته شد؛ نمای ادمین برای رکوردهای `needsManualReview` نیست؛ `failed`های قدیمی TopUp بازبینی نمی‌شوند.

---

**قبلاً: Phase 2.2A — آشتی‌سازی خودکار TopUpهای نیمه‌کاره.**

- **Cron:** `GET /api/v1/cron/topup-reconcile` (منسوخ — در 2.2A.2 روزانه شد؛ نگاه کنید بلوک بالا). بدون `CRON_SECRET` ← ۵۰۳؛ هدر نادرست ← ۴۰۱ (همان الگوی Cron اعلان‌ها). منطق در `lib/wallet/reconcile-topups.ts`.
- **انتخاب:** `pending` یا `processing` کهنه (بیش از TTL) با سن ≥ ۱۰ دقیقه، بدون `reconciliationNote`، قدیمی‌ترین اول، حداکثر ۲۰ رکورد و بودجه ۴۰ ثانیه در هر اجرا. خطای یک رکورد بقیه را متوقف نمی‌کند.
- **بازیابی:** همان `processTopupCallback` (Claim اتمیک + کلید `topup-credit:<id>`) با `mode: "reconcile"`. Cron و Callback هم‌زمان یا دو Cron هم‌زمان فقط یک اعتبار می‌دهند (Claim + کلید).
- **Exception بعد از Claim:** فقط مالک `processingToken` وضعیت را به `pending` برمی‌گرداند، سپس خطا دوباره پرتاب می‌شود. (قبلاً تا TTL در `processing` می‌ماند.)
- **رکورد قدیمی (> ۴۸ ساعت):** بدون Verify فقط `reconciliationNote = manual_review_required: unverified_after_max_age` می‌گیرد؛ هرگز `failed` نمی‌شود و از Cronهای بعدی کنار می‌رود. نمایش آن در Dashboard ساخته نشده.
- **کد خطای قطعی در Cron:** چون معنی `-50/-51/-53/-54` با مستند رسمی تأیید نشده (NOT VERIFIED)، Cron خودکار `failed` نمی‌کند؛ رکورد `pending` می‌ماند و با `reconciliationNote` علامت می‌خورد. رفتار Callback کاربر و نگاشت کدها بدون تغییر ماند.
- **Race:** `getOrCreateWallet` حالا E11000 را می‌گیرد و دوباره می‌خواند. مسیر Initiate تغییر نکرد: رکورد تکراری فقط رکورد است و هر کدام جدا با Authority خودش یک‌بار اعتبار می‌گیرد.
- **Deploy:** فیلد `reconciliationNote` (Additive) + Index جدید `{status, createdAt}` روی `WalletTopup`. `CRON_SECRET` باید در Vercel تنظیم باشد.
- **تست:** ۱۹ تست جدید/تغییر‌یافته (مجموع ۸۹۴) با Fake Store. **NOT VERIFIED:** هم‌زمانی/Transaction/Unique Index روی Mongo واقعی (Replica Set نداریم)؛ رفتار گذرگاه برای Verify مجدد (`101`) و Authority تأییدنشده؛ معنی چهار کد.
- **باقی‌مانده:** نمایش رکوردهای علامت‌خورده برای ادمین؛ آشتی‌سازی Payment سفارش (Phase 3)؛ تعدیل دستی/ثبت برداشت/پرداخت سفارش بدون کلید؛ رشد `appliedOperationKeys`.

---

**آخرین کار: Phase 2.1 — Idempotency رد درخواست برداشت (`wallets/withdrawals/[id]/review`).**

- **علت:** Route وضعیت را می‌خواند، `adjustWalletBalance` را بدون کلید صدا می‌زد، سپس `save()`. دو رد هم‌زمان یا Retry بعد از کرش، دوبار اعتبار می‌داد (یافته F-06 Audit).
- **سرویس:** `lib/wallet/review-withdrawal.ts` (`reviewWithdrawal`). Route فقط Auth/Validation/پاسخ/ActivityLog دارد. کدهای پاسخ حفظ شد: ۴۰۴ ناموجود/شناسه نامعتبر، ۴۰۹ قبلاً بررسی‌شده، ۵۰۳ جدید برای «استرداد کامل نشد، دوباره رد کنید».
- **طراحی:** فیلد افزایشی `WithdrawalRequest.rejectionStartedAt` (بدون تغییر enum). رد: (۱) Claim اتمیک روی `status:"pending"`؛ (۲) اعتبار با کلید `withdrawal-refund:<id>` + نهایی‌سازی `rejected` با شرط `status:"pending"` در `runInTransaction`. ترتیب «اعتبار، بعد rejected» یعنی `rejected` هرگز بدون استرداد نیست. تأیید: `pending→approved_paid` اتمیک با شرط `rejectionStartedAt: null`، پس تأیید بعد از شروع رد ۴۰۹ می‌گیرد.
- **بازیابی:** کرش بین اعتبار و نهایی‌سازی، وضعیت را `pending` با `rejectionStartedAt` می‌گذارد. رد دوباره همان کلید را می‌گیرد (اثر مالی تکراری ندارد؛ ردیف تراکنش جاافتاده ترمیم می‌شود) و فقط نهایی می‌کند. Job خودکار نیست؛ ادمین باید دوباره رد کند.
- **محدودیت:** درخواستِ رد‌شروع‌شده فقط با رد دوباره بسته می‌شود (تأیید ممنوع). `balanceAfter` ردیف ترمیمی تقریبی است.
- **تست:** ۱۵ تست جدید (مجموع ۸۷۵) با Fake Store. **NOT VERIFIED:** هم‌زمانی/Transaction/Unique Index روی Mongo واقعی.
- **باقی‌مانده (Audit Phase 2):** تعدیل دستی ادمین و ثبت برداشت و کسر/استرداد پرداخت سفارش هنوز بدون کلید؛ نبود Job آشتی‌سازی TopUp؛ `failed` نهایی در Callback زودهنگام؛ رشد `appliedOperationKeys`.

---

**آخرین کار: Security Phase 2 — امنیت Callback شارژ کیف پول (`wallet/topup/callback`).**

- **سرویس:** `lib/wallet/process-topup-callback.ts` (Route فقط Redirect). `Status`/`amount` کلاینت نادیده؛ همیشه Verify با درگاه روی `WalletTopup.amount`. قبلاً `Status!=OK` بدون Verify مستقیم `failed` می‌شد و خطای موقت درگاه هم دائمی بود.
- **Claim اتمیک:** `WalletTopup` فیلدهای `processingToken`/`processingStartedAt` + وضعیت `processing`. فقط مالک Token نهایی می‌کند. TTL ۲ دقیقه فقط Heuristic است؛ امنیت مالی به آن وابسته نیست.
- **اعتبار Idempotent:** کلید `topup-credit:<topupId>`. در `adjustWalletBalance` کلید در «همان نوشتن اتمیک» `$inc` روی Wallet ثبت می‌شود (`Wallet.appliedOperationKeys`، فیلتر `$ne`). پس کرش بین `$inc` و ردیف تراکنش، اعتبار دوباره نمی‌دهد و Retry ردیف جاافتاده را می‌سازد. ترتیب: اعتبار، سپس `paid` (در `runInTransaction`).
- **خطا:** retryable → `pending`؛ فقط -50/-51/-53/-54 → `failed`. خطای DB → `status=pending` بدون افشا. صفحه `/wallet/topup/result` نمای `pending` دارد.
- **Deploy:** Unique Index جزئی `WalletTransaction.idempotencyKey` از Phase 1 هست؛ قبل از آن هیچ کلیدی نبود، پس تکراری ندارد. Index جدید اضافه نشد. فیلدهای جدید Additive.
- **تست:** ۱۸ تست جدید (مجموع ۸۶۰) با Fake Store. **NOT VERIFIED:** هم‌زمانی/Transaction/Unique Index روی Mongo واقعی.
- **TODO:** Job آشتی‌سازی TopUpهای `processing/pending` قدیمی؛ Phase 6 (`alreadyPaid`).

---

**آخرین کار: Security Phase 1 — امنیت Callback پرداخت سفارش (`payments/callback`).**

- **سرویس:** `lib/payment/process-gateway-callback.ts` (Route فقط Redirect می‌سازد). `Status`/`amount` کلاینت کاملاً نادیده گرفته می‌شود؛ همیشه Verify با درگاه روی `Payment.amount` ذخیره‌شده. Authority با Regex اعتبارسنجی می‌شود و فقط `provider: "zarinpal"` پردازش می‌شود.
- **Claim اتمیک:** `Payment` فیلدهای جدید `processingToken`، `processingStartedAt`، `reconciliationNote` (Additive). فقط یک درخواست با `findOneAndUpdate` شرطی `pending → processing` می‌برد؛ نهایی‌سازی فقط با Token مالک. Claim کهنه (TTL ۲ دقیقه) قابل تصاحب است.
- **خطای موقت ≠ شکست:** `verifyZarinpalPayment` پرچم `retryable` دارد. (قدیمی؛ در Phase 2.2B اصلاح شد: این چهار کد دیگر شکست قطعی نیستند و Payment را `pending` + علامت بررسی دستی می‌کنند) کدهای -50/-51/-53/-54 `retryable: false`اند؛ شبکه/HTTP/کد ناشناخته → Payment `pending` می‌ماند (بدون Fail، بدون استرداد) و صفحه `/payment/result?status=pending` نمایش داده می‌شود. خطای DB هم → `pending` بدون افشای جزئیات.
- **استرداد Idempotent:** `WalletTransaction.idempotencyKey` (Unique Index جزئی) + `adjustWalletBalance({idempotencyKey, session})`. کلید استرداد: `payment-refund:<paymentId>`. `lib/db/transaction.ts` (`runInTransaction`) در Atlas Transaction می‌زند، در Standalone Fallback بدون Session دارد (ترتیب: اول استرداد، بعد Finalize؛ بازیابی بعد از Crash با تصاحب Claim کهنه + کلید یکتا). **Index جدید هنگام Deploy ساخته می‌شود.**
- **Reconciliation:** اگر پرداخت تأییدشده برای سفارشی برسد که قبلاً کامل پرداخت شده، `reconciliationNote = duplicate_payment_order_already_covered` ثبت می‌شود؛ استرداد خودکار انجام نمی‌شود (Phase 3).
- **تصمیم باز:** `Order.paidAmount`/`recalculateOrderPaymentTotals` همچنان به Callback وصل نیست (تصمیم قبلی پروژه).
- **تست:** ۲۶ تست جدید (مجموع ۸۴۲): هم‌زمانی/تکرار/Timeout/Crash با Fake Store اتمیک. **NOT VERIFIED:** هم‌زمانی روی Mongo واقعی و Transaction روی Atlas (`mongodb-memory-server` نداریم).
- **TODO:** Phase 2 Race شارژ کیف پول (`wallet/topup/callback` همان الگو)، Phase 6 باگ `alreadyPaid` در `initiate-order-payment` (فقط `amount` جمع می‌شود نه `walletAmount`) و Reuse هم‌زمان Payment باز، Job آشتی‌سازی Paymentهای `pending/processing` قدیمی، تست DB واقعی.

---

**آخرین کار: Review Submission & User Delete (Storefront) — فرم ثبت نظر، آپلود تصویر،
نمایش «نظر شما» و حذف نظر خود کاربر در صفحه محصول.**

- **سرویس سرور:** `lib/reviews/my-review.ts` (`getMyReviewState`) — بدون Route جدید؛ DTO بدون
  `rejectionReason`/`publicId`. `canReview` فقط از Eligibility می‌آید (نه از وجود Review).
- **UI:** `product-review-actions.tsx` (Guest → لینک ورود با `redirect`؛ Pending/Approved/Rejected؛
  حذف با تأیید در `StorefrontSheet`)، `product-review-form.tsx`، `review-rating-input.tsx`
  (Radiogroup، RTL)، `review-image-picker.tsx` (Cropper ۳:۴ + Cloudinary، حداکثر ۲)، `my-review-card.tsx`.
  Helperهای خالص: `lib/storefront/review-form.ts`، `review-form-messages.ts`.
- **رفتار:** پس از POST موفق State محلی به Pending می‌رود (بدون Refresh)؛ خطای ۴۰۱/۴۰۳/۴۰۴/۴۰۹
  `router.refresh()` می‌زند. Review ردشده تا حذف شدن مانع ثبت جدید است («حذف و ثبت نظر جدید»).
- **محدودیت:** تصاویر آپلودشده‌ای که نظر ثبت نمی‌شود در Cloudinary می‌مانند (Cleanup نداریم).
- **بازطراحی UI (پس از بازخورد):** همه‌ی دیدن/نوشتن/حذف نظر فقط داخل پاپ‌آپ نظرات است (نه صفحه محصول)؛
  «نظر شما» اولین مورد پاپ‌آپ است (slot `children` کارت خلاصه → `ProductReviewsSheet`). کارت خلاصه:
  آیکن کنار عنوان، امتیاز وسط‌چین، سه ستون (نظرات/توصیه می‌کنم/توصیه نمی‌کنم) خاکستری روی سفید.
  هر نظر: کارت خاکستری با مارجین، نام مخفف + بج خریدار، تاریخ، متن (۵ خط، خط‌های خالی حذف:
  `lib/storefront/review-text.ts`)، ستاره/توصیه. `StorefrontSheet` پراپ `tall` دارد. تأیید حذف
  داخل کارت است. با بسته شدن پاپ‌آپ، اگر ثبت/حذفی شده بود `router.refresh()` اجرا می‌شود.

**قبلاً: Reviews Storefront (فقط نمایش) — کارت خلاصه + Sheet لیست نظرات.**

- **API عمومی:** `GET /api/v1/reviews?productId=&page=&limit=` (بدون Login؛ limit ≤ ۲۰،
  پیش‌فرض ۱۰). خروجی: `data.items` (DTO عمومی) + `data.stats` + `pagination` (سطح بالا).
  فقط `publicVisibleReviewFilter` (approved + حذف‌نشده)؛ محصول `draft`/حذف‌شده/ناموجود → ۴۰۴،
  `archived` مجاز. Service: `lib/reviews/public-list.ts` (`getPublicReviewsPage`).
- **DTO عمومی:** `lib/reviews/public-serialize.ts` — فقط `displayName, rating, recommendation,
  text, isVerifiedBuyer, images[{url,width,height}], createdAt`. نام: «محمد رضایی» → «محمد ر.»،
  بدون نام/شبیه شماره → «کاربر». `publicId`، شناسه کاربر/Review، `order`، `status` و … هرگز نمی‌روند.
  `notRecommendCount` = `ratingCount − recommendCount` (Backend Stats فیلد جدا ندارد؛ Backend تغییر نکرد).
- **Summary (Server):** `lib/storefront/get-product-review-summary.ts` (`getProductReviewStats`)،
  خطا → `null` و کارت پنهان می‌شود (صفحه نمی‌افتد). `product-reviews-summary-card.tsx` بین
  «ویژگی‌های محصول» و «محصولات مشابه»؛ هدر فقط متنی. بدون Review: «هنوز نظری ثبت نشده» / «بدون امتیاز»،
  شمارنده‌ها ۰ و بدون دکمه. فرمت‌ها: `lib/storefront/review-summary-format.ts`.
- **Sheet:** `storefront-sheet.tsx` (کامپوننت جدید) —
  موبایل Bottom Sheet با Drag روی هدر (`bottom-sheet-math.ts`)، دسکتاپ Modal (`max-w-lg`، Drag غیرفعال)،
  `max-h-[85vh]`، Scroll Lock شمارنده‌ای (`lib/storefront/scroll-lock.ts`، Sheet+Lightbox هم‌زمان امن)،
  `role="dialog"`/`aria-modal`، Escape، Focus به دیالوگ و بازگشت به دکمه «خواندن نظرات».
- **لیست:** `product-reviews-sheet.tsx` — Fetch فقط بعد از باز شدن، `ui/pagination` کنترل‌شده،
  Race با `cancelled` + `AbortController`، صفحه خالی → آخرین صفحه معتبر، Skeleton، `ui/error-state` + Retry.
  Stats فقط از Props (Render اولیه) — با تغییر صفحه دوباره Fetch نمی‌شود.
- **تصاویر:** Thumbnail ۴۸×۶۴ (۳:۴) زیر متن، `review-image-lightbox.tsx` (Portal، `object-contain`،
  Escape/Overlay/Close؛ بدون Gallery).
- **تست:** ۲۸ تست جدید (مجموع ۷۶۳). Lint ✅ Typecheck ✅ Build ✅.
- **محدودیت‌ها:** تست UI (Sheet/Drag/Lightbox) خودکار نیست (`environment: node`) — دستی روی
  Vercel/موبایل بررسی شود. Focus Trap کامل نداریم (فقط Focus اولیه و بازگشت). Scroll Lock روی دسکتاپ
  عرض Scrollbar را جبران نمی‌کند. `Button` مشترک `ref` نمی‌پذیرد؛ دکمه از Wrapper پیدا می‌شود.
- **TODO:** (انجام شد در Phase «Review Submission & User Delete».)

---

**قبلاً: سیستم نظرات و امتیازدهی (Reviews) — Backend + Dashboard.**

- **مدل:** `src/models/Review.ts` (نگاه کنید بخش ۹). Soft delete با `deletedAt`،
  Snapshot خریدار (`isVerifiedBuyer` + `order`)، Unique جزئی
  `{user, product}` با `deletedAt: {$type: "null"}` — فقط یک Review فعال
  برای هر کاربر/محصول؛ بعد از حذف دوباره مجاز است؛ ثبت هم‌زمان → ۴۰۹.
- **Service:** `src/lib/reviews/` — `service.ts` (create/deleteOwn/adminDelete/
  moderate)، `eligibility.ts` (خریدار + قوانین محصول)، `images.ts`
  (اعتبارسنجی Cloudinary)، `queries.ts` (Query عمومی + آمار + لیست ادمین)،
  `serialize.ts`، `constants.ts` (۴۸۰ نویسه، ۲ تصویر، ۳:۴، Lifecycle).
  Validation: `src/lib/validations/reviews.ts`. Route فقط orchestration است.
- **Verified Buyer:** سفارش همین کاربر + شامل همین محصول + `status = delivered`
  (`shipped/cancelled/returned` نه). Snapshot هنگام ثبت؛ اگر Order بعداً
  `returned` شود (مسیر `delivered → returned` در State Machine مجاز است)،
  `isVerifiedBuyer` عوض نمی‌شود.
- **قوانین محصول:** `published` مجاز | `archived` فقط خریدار قبلی (وگرنه ۴۰۳) |
  `draft`/حذف‌شده → ۴۰۴. Review قدیمی با آرشیو شدن محصول حذف نمی‌شود.
- **Lifecycle:** ثبت = `pending`؛ `pending→approved|rejected`،
  `approved→rejected`؛ `rejected→approved` ممنوع (۴۰۹). تغییر وضعیت با فیلتر
  اتمیک روی وضعیت مبدأ. Review تغییرناپذیر است (User و Admin ویرایش ندارند).
  `rejectionReason` اختیاری، حداکثر ۳۰۰ نویسه.
- **Visibility:** فقط `approved + deletedAt: null` — تعریف یکتا:
  `publicVisibleReviewFilter` در `queries.ts`. آمار (میانگین/تعداد/توصیه/
  خریدار) با Aggregation هنگام Query (`getProductReviewStats`)، بدون فیلد
  جدید روی Product. **Storefront API ساخته نشده**؛ Phase بعد از همین
  Service استفاده می‌کند.
- **API مشتری:** `POST /api/v1/reviews`، `DELETE /api/v1/reviews/:id`
  (نظر دیگران → ۴۰۴). فقط `requireAuthenticatedUser`؛ `status`/
  `isVerifiedBuyer`/`order`/`moderatedBy`/`deletedAt` هرگز از Client خوانده
  نمی‌شوند. هر کاربر Login‌شده (از جمله Staff/Admin) می‌تواند ثبت کند.
- **API ادمین:** `GET /reviews/admin` (فیلتر: status, product, user, rating,
  verified, search)، `GET /reviews/admin/:id`، `POST .../approve`،
  `POST .../reject`، `DELETE /reviews/admin/:id` (Soft).
- **RBAC:** `REVIEWS_READ` (Staff/Admin/Super Admin)، `REVIEWS_MANAGE`
  (Admin/Super Admin). Activity Log: `review.approved|rejected|deleted`.
- **تصاویر (N.5-1، N.5-4):** target جدید `review-image` در
  `POST /api/v1/uploads/sign` — بدون Permission ادمین، اما فقط برای کاربر
  Login‌شده‌ای که خریدار همان محصول است و محصول معتبر است (body:
  `{target, productId}`). پوشه امضاشده اختصاصی کاربر است:
  `saghchi-carpet/reviews/<userId>` (مالکیت تصویر). Backend فقط `url+publicId`
  می‌پذیرد؛ HTTPS، Host `res.cloudinary.com`، Cloud خودمان، بدون
  Transformation، `publicId` هم‌خوان با URL و داخل پوشه همان کاربر، حداکثر ۲،
  و ابعاد/نسبت **۳:۴ با تلورانس ۱٪** از Cloudinary Admin API (`api.resource`).
  Cropper پروژه (`react-easy-crop`، `ImageCropModal`) بدون تغییر ۳:۴ است.
  حذف Review: پاک‌سازی تصاویر Best-effort و غیرمسدودکننده.
- **Dashboard:** `/dashboard/reviews` (لیست، فیلتر، جزئیات، Approve/Reject/
  Delete با ConfirmDialog؛ Staff فقط مشاهده). متن Plain Text نمایش داده
  می‌شود. منوی «نظرات» اضافه شد.
- **تست:** ۵۶ تست جدید (مجموع ۷۳۵). Lint ✅ Typecheck ✅ Build ✅.
- **محدودیت‌ها:** تست DB واقعی (Unique Index/Race) نیاز به
  `mongodb-memory-server` دارد (تأییدنشده)؛ Unique Index فقط از نظر تعریف
  Schema تست شده و Race با شبیه‌سازی E11000. Rate limit نداریم (تأییدنشده).
  آمار Aggregation فقط با Mock/ساختار تست نشده و باید روی Vercel دستی چک شود.

---

**آخرین کار:** کاربر یک Master Workflow جدید برای توسعه Storefront
ارائه کرد («Storefront Development Workflow») که ترتیب Phaseهای
Homepage را نسبت به لیست قبلی (بخش ۵) تغییر می‌دهد — ترتیب جدید و
معتبر:

Phase 1: Mobile Bottom Bar → Phase 2: Desktop Header → Phase 3: Hero
Slider → Phase 4: Special Offers Carousel → Phase 5: Latest Products
Carousel → Phase 6: Most Discounted Carousel → Phase 7: Best Sellers
Carousel → Phase 8: سایر بخش‌ها (در صورت نیاز) → Phase 9: Footer.

این ترتیب جایگزین لیست قدیمی «Planned» (بخش ۵) می‌شود؛ لیست قدیمی
دیگر معتبر نیست (نگاه کنید بخش ۵ برای نسخه به‌روزشده).

**Phase 1 (Mobile Bottom Bar) انجام شد:**
- Route Group `(storefront)` دوباره ساخته شد (`layout.tsx` با کلاس
  `storefront` + `page.tsx` Placeholder موقت — فقط برای اینکه Route
  Group قابل build باشد؛ محتوای واقعی صفحه اصلی در Phaseهای بعدی
  اضافه می‌شود).
- Token های مستقل `--sf-*` (پالت navy/blue، تصمیم قبلاً تأییدشده)
  دوباره در `globals.css` داخل کلاس `.storefront` اضافه شدند —
  دقیقاً همان مقادیر قبلی، چون این تصمیم Discard نشده بود، فقط
  پیاده‌سازی‌اش حذف شده بود.
- `src/components/storefront/mobile-bottom-bar.tsx`: ۵ تب (خانه،
  دسته‌بندی‌ها، سبد خرید، علاقه‌مندی‌ها، حساب من)، فقط زیر `sm`
  نمایش داده می‌شود (`sm:hidden`)، `safe-area-inset-bottom` برای
  گوشی‌های دارای Notch، حالت Active بر اساس `usePathname`. بج سبد
  خرید فعلاً همیشه ۰ است (Cart واقعی نیاز به Login دارد و اتصال آن
  خارج از Scope همین ماژول است — طبق بند ۵۲ Master Prompt: صفر واقعی
  به‌جای عدد ساختگی).
- `src/app/page.tsx` قدیمی حذف و با `(storefront)/page.tsx` جایگزین
  شد (Next.js اجازه دو `page.tsx` هم‌مسیر در `/` را نمی‌دهد).
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۲۷۷ تست) ✅، Build ✅.

**اصلاح ظاهری Phase 1 (بعد از تأیید کارفرما با تصویر رفرنس):**
Restyle کامل `MobileBottomBar` طبق رفرنس دقیق کارفرما — Backdrop
شیشه‌ای/شفاف (`bg-white/75 backdrop-blur-xl`، بدون Border توپر)،
آیکون/متن غیرفعال خاکستری (`text-gray-400`) و **بدون Label**، Label
فقط زیر آیتم فعال نمایش داده می‌شود، رنگ آیتم فعال فعلاً **Indigo
همان Token دشبورد** (`var(--color-primary)`, #4f46e5) به‌جای پالت
`--sf-*` (کارفرما گفته «فعلاً» — یعنی موقتی است، بعداً ممکن است تغییر
کند)، ارتفاع بار از ۵۶px به ۶۸px افزایش یافت (`layout.tsx` هم با
`pb-[76px]` هماهنگ شد)، و روی آیکون فعال یک Glow محو با
`drop-shadow` رنگ Indigo اضافه شد. تست‌ها دوباره اجرا و سبز شدند
(۲۷۷ تست، Build موفق).

**ماژول جدید (خارج از ترتیب مستند Phaseهای قبلی، به درخواست صریح
کارفرما بعد از تأیید Bottom Bar): Mobile Top Bar.**

**تلاش اول رد شد کامل (Rejected → Revert):** نسخه پس‌زمینه رنگی
Indigo با ارتفاع ~۳۰٪ صفحه و «شکم» منحنی SVG در لبه پایین، بعد از دو
دور اصلاح جزئی، در نهایت توسط کارفرما کاملاً رد شد («نه اصلا راضی
نبودم، کلا پاکش کن»). طبق قانون پروژه (بخش ۱۰ Master Workflow:
Rejected → Revert → Redesign)، این تلاش کامل Revert شد
(commit `revert(storefront): remove rejected top bar design`) —
هیچ اثری از آن باقی نماند.

**نسخه فعلی (طراحی از صفر، بر اساس رفرنس جدید کارفرما):**
یک اپ مالی مینیمال با پس‌زمینه **سفید** (نه رنگی) و بدون هیچ منحنی
Hero-style:

- سمت راست (start در RTL): یک Badge برند دایره‌ای Indigo با متن
  «فس» (دو حرف اول «فرش سقطچی»، هم‌الگو با روش Initials موجود در
  `dashboard-shell.tsx`) — چون فایل Logo واقعی هنوز آپلود نشده؛
  جایگزین موقت Avatar پروفایل در رفرنس.
- سمت چپ (end در RTL): سه دکمه دایره‌ای خاکستری‌روشن (`bg-gray-100`)
  — Search، Bell (اعلان)، Headphones (پشتیبانی) — دقیقاً مطابق رفرنس.
- **مکانیزم RTL:** چون کل سایت از قبل `dir="rtl"` است، فقط با
  گذاشتن Logo اول و گروه آیکون‌ها دوم در DOM + `justify-between`،
  چیدمان به‌طور طبیعی MIRROR می‌شود (Logo راست، آیکون‌ها چپ) — بدون
  نیاز به `flex-row-reverse` یا کد اضافه.
- نقطه قرمز Badge اعلان روی آیکون Bell در رفرنس **عمداً حذف شد** —
  چون هیچ داده واقعی اعلان‌خوانده‌نشده در Backend وجود ندارد و
  نمایشش یک Badge ساختگی می‌بود (طبق همان اصل صفر واقعی Bottom Bar).
- بخش‌های دیگر رفرنس (Total Balance، دکمه‌های Top Up/Send/More،
  AI Insights، Transactions) **عمداً پیاده‌سازی نشدند** — کارفرما
  فقط «تاپ بار» (همان ردیف بالا) را خواسته بود، نه کل صفحه رفرنس.

فایل: `src/components/storefront/mobile-top-bar.tsx`، در
`(storefront)/page.tsx` استفاده می‌شود (فقط موبایل، `sm:hidden`؛ در
Desktop معادلش Phase «Desktop Header» جداگانه خواهد بود). لینک‌های
`/search`، `/notifications`، `/support` هنوز صفحه ندارند —
Placeholder Navigation مثل الگوی Bottom Bar. تست‌ها:
TS/ESLint/Vitest (۲۷۷)/Build همه سبز.

**هماهنگ‌سازی Top Bar با Bottom Bar (بعد از دیدن نسخه Deploy‌شده در
موبایل واقعی، کارفرما گفت این دو با هم هماهنگ نیستند):**
- Backdrop هر دو یکسان شد: `bg-white/75 backdrop-blur-xl` +
  `border` محو (Top Bar قبلاً `bg-white` توپر بود).
- رنگ آیکون‌های Top Bar از `--sf-ink` تیره به `text-gray-400` تغییر
  کرد تا با رنگ حالت غیرفعال آیکون‌های Bottom Bar یکی باشد؛ ضخامت
  (`strokeWidth 1.75`) از قبل هم یکسان بود.
- نقطه Badge اعلان روی آیکون Bell اضافه شد (رنگ Indigo، هم‌رنگ حالت
  فعال Bottom Bar) — اما **نمایشش شرطی و پیش‌فرض خاموش است**
  (`hasUnreadNotifications = false`)، دقیقاً هم‌الگو با بج سبد خرید
  در Bottom Bar: رنگ مشخص شده طبق خواسته کارفرما، ولی تا API واقعی
  اعلان‌ها وصل نشود صفر/عدم‌نمایش واقعی است، نه ساختگی. برای فعال
  کردن، فقط این یک Boolean باید به داده واقعی وصل شود.

**نکته مهم غیرمرتبط با کد:** کارفرما یک اسکرین‌شات از موبایل واقعی
فرستاد که در آن به‌نظر می‌رسید Label «خانه» بالای صفحه هم افتاده.
این واقعاً باگ نبود — یک Artifact شناخته‌شده اسکرین‌شات
Full-Page کروم است که عناصر `position: fixed` (مثل Bottom Bar ما)
را در هر بخش از تصویر ترکیبی تکرار می‌کند. توضیح داده شد، نیازی به
تغییر کد نبود.

**Top/Bottom Bar تأیید شد (نسخه هماهنگ‌شده). ماژول Polish بعدی —
پنج درخواست مجزا در یک پیام:**

- **بک‌گراند صفحات Storefront** از سفید به `bg-gray-100` (خاکستری
  کم‌رنگ) تغییر کرد — فقط داخل `.storefront` (Dashboard اثر
  نگرفت)، در `(storefront)/layout.tsx`.
- **غیرفعال‌سازی Zoom موبایل** با `export const viewport: Viewport`
  (`maximumScale: 1, userScalable: false`) — این Export فقط در
  `(storefront)/layout.tsx` است (نه Layout ریشه)، پس فقط روی
  Storefront اثر دارد؛ Dashboard همچنان Zoom عادی دارد (بهتر برای
  Accessibility ادمین).
- **Top Bar و Bottom Bar هر دو «فیکس» شدند طبق درخواست صریح.**
  Bottom Bar از قبل `fixed` بود. Top Bar از `sticky top-0 z-40`
  استفاده می‌کند نه `fixed` خالص — از نظر بصری همان رفتار «چسبیده
  به بالا حین اسکرول» را می‌دهد، اما چون فضای خودش را در Flow صفحه
  حفظ می‌کند، نیازی به Padding جبرانی دستی روی محتوای زیرش نیست
  (برخلاف Bottom Bar). این یک تصمیم فنی آگاهانه بود، نه انحراف از
  خواسته کارفرما.
- **پاپ‌آپ نوتیفیکیشن تکمیل شد:** کامپوننت مستقل
  `src/components/storefront/notification-bell.tsx` (Client
  Component) — کلیک روی آیکون Bell پاپ‌آپ را باز/بسته می‌کند، کلیک
  بیرون از پاپ‌آپ (`pointerdown` روی `document`، برای پشتیبانی
  درست تاچ) و کلید Escape هم آن را می‌بندند. محتوای پاپ‌آپ یک Empty
  State واقعی است («اعلانی برای نمایش وجود ندارد») — چون هنوز API
  واقعی اعلان‌ها در Backend وجود ندارد؛ `hasUnread` هم‌چنان `false`
  است (هم‌الگو با بج سبد خرید). به‌محض اتصال API واقعی، فقط باید
  `hasUnread` و لیست اعلان‌ها به داده واقعی وصل شوند، ساختار پاپ‌آپ
  از قبل آماده است.

فایل‌ها: `(storefront)/layout.tsx`،
`components/storefront/mobile-top-bar.tsx`،
`components/storefront/notification-bell.tsx` (جدید). تست‌ها:
TS/ESLint/Vitest (۲۷۷)/Build همه سبز، بدون هیچ Warning جدید
(از‌جمله Viewport).

**پاپ‌آپ نوتیفیکیشن بازطراحی شد (رفرنس غنی‌تر کارفرما):** طبق
درخواست صریح («چون فعلا داده‌ای نداریم از Mock استفاده کن»)، آرایه
`MOCK_NOTIFICATIONS` در `notification-bell.tsx` اضافه شد — ۴ آیتم
Mock **مختص مشتری Storefront** (ارسال سفارش، کد تخفیف، تخفیف
محصول موردعلاقه، تأیید پرداخت) نه اعلان‌های ادمین‌محور رفرنس کارفرما
(که برای Dashboard مناسب‌تر بود). هر آیتم یک Badge آیکون رنگی
متفاوت دارد (آبی/بنفش/صورتی/سبز — طبق درخواست «رنگ‌های متنوع و
شاد»)، همراه نقطه Unread، Timestamp، و دکمه «علامت‌گذاری همه»
(Client-side، چون API واقعی نیست). موقعیت پاپ‌آپ از Absolute
نسبت‌به دکمه کوچک Bell به `fixed` با `left-4` (هم‌راستا با Padding
افقی صفحه) تغییر کرد تا واقعاً به حاشیه چپ بچسبد (طبق درخواست
صریح). یک فلش/مثلث کوچک CSS بالای پاپ‌آپ به دکمه Bell اشاره
می‌کند. فوتر «مشاهده همه اعلان‌ها» به `/notifications` (هنوز
نساخته) لینک می‌دهد. تست‌ها: TS/ESLint/Vitest (۲۷۷)/Build همه سبز.

**اصلاح جزئی موقعیت پاپ‌آپ (کارفرما محتوا را تأیید کرد، فقط فاصله):**
فاصله بالای پاپ‌آپ با Top Bar به صفر رساندیم (`top: safe-area +
68px`، دقیقاً ارتفاع خود Top Bar) تا مماس با لبه پایین آن باشد.
موقعیت فلش/مثلث از یک عدد تقریبی (`left-7`) به یک عدد محاسبه‌شده
(`left: 66px`) تغییر کرد تا دقیقاً زیر دکمه Bell بیفتد، نه جایی
وسط Search/Support — محاسبه بر اساس موقعیت واقعی گروه آیکون‌ها
(نگاه کنید کامنت بالای `notification-bell.tsx` برای فرمول کامل).

**پاپ‌آپ «پشتیبانی» جایگزین لینک ساده `/support` شد (درخواست صریح
کارفرما، بعد از اضافه‌شدن لینک‌های پیام‌رسان در «تنظیمات ← تماس با
ما»):** کامپوننت مستقل `src/components/storefront/support-popup.tsx`
(Client Component) — دقیقاً هم‌الگوی بصری/رفتاری `NotificationBell`
(همان شل Fixed/فلش/بستن با کلیک بیرون یا Escape)، اما به‌جای فهرست
اعلان، فهرست راه‌های تماس را نشان می‌دهد:

- داده از `ContactUs` (نه یک Fetch جدا در خود Component) در همان
  Server Component صفحه اصلی خوانده می‌شود (`getSupportContactSafe`
  در `page.tsx`، هم‌الگوی بقیهٔ Getterهای همان فایل) و به
  `MobileTopBar` → `SupportPopup` Prop داده می‌شود.
- هر ردیف فقط وقتی لینک/شماره مربوطه در Dashboard پر شده باشد
  نمایش داده می‌شود (`تماس تلفنی`، `گفتگو با پشتیبانی` =
  `supportAdminLink`، تلگرام، واتساپ، روبیکا، ایتا) — نه فقط یک
  آیکون تنها، بلکه آیکون رنگی + عنوان + توضیح، طبق درخواست صریح.
- آیکون‌ها با رنگ اختصاصی خودشان (نه یک‌رنگ یکسان): تلگرام/واتساپ
  رنگ رسمی برند (از همان `social-icons.tsx` موجود فوتر، برای
  جلوگیری از Duplicate SVG)؛ تماس تلفنی سبز (رنگ متعارف «تماس» در
  اپ‌های ایرانی، نه یک برند خاص)؛ گفتگو با پشتیبانی همان Indigo
  سازمانی پروژه (`--color-primary`)؛ روبیکا/ایتا چون رنگ رسمی
  تأییدشده‌ای در پروژه نداریم، تقریبی انتخاب شدند (کامنت بالای
  `buildItems` در خود فایل) — اگر بعداً رنگ رسمی مشخص شد، فقط همان
  دو مقدار باید عوض شوند.
- موقعیت فلش پاپ‌آپ: چون Support سومین/آخرین دکمه در گروه
  آیکون‌هاست (نه وسط مثل Bell)، `left: 14` محاسبه شد (یک عرض دکمه +
  Gap = ۵۲px کمتر از فلش Bell که `left: 66` است).

فایل‌ها: `support-popup.tsx` (جدید)، `mobile-top-bar.tsx` (Prop
`support` اضافه شد)، `(storefront)/page.tsx` (`getSupportContactSafe`
اضافه شد). تست‌ها: TS/ESLint/Vitest (۳۴۴)/Build همه سبز.

**Phase 3: Hero Slider انجام شد** (کاربر بین Desktop Header و Hero
Slider، Hero Slider را انتخاب کرد — جای Phase 2/3 عملاً جابه‌جا
شد). کامپوننت `src/components/storefront/hero-slider.tsx` (Client
Component — Autoplay + Swipe لمسی + Dot Indicator واقعاً نیاز به
State/Interactivity دارند). داده Mock (۳ اسلاید، Gradient رنگی
به‌جای عکس واقعی چون هنوز Asset ای آپلود نشده و مدل Banner در
Backend وجود ندارد — طبق تصمیم ثبت‌شده در بخش ۵). روی همه
Breakpoint‌ها نمایش داده می‌شود (برخلاف Top/Bottom Bar که فقط
موبایل بودند). **نکته فنی مهم:** ردیف اسلایدها عمداً `dir="ltr"`
دارد (Override نسبت به بقیه سایت) تا محاسبه `translateX` در تداخل
با ترتیب برعکس Flex در RTL گم نشود؛ محتوای هر اسلاید دوباره
`dir="rtl"` می‌گیرد. چون Fetch واقعی/Async هنوز در کار نیست،
`loading.tsx` برای این بخش فعلاً لازم نبود (وقتی API واقعی Banner
وصل شد، طبق بند ۲۱-۲۲ باید HeroSkeleton واقعی اضافه شود). تست‌ها:
TS/ESLint/Vitest (۲۷۷)/Build همه سبز.

**مدل واقعی Banner ساخته شد — Hero Slider دیگر Mock نیست.** طبق
درخواست صریح کارفرما («فیچر افزودن اسلایدر رو فراموش کردیم») +
«mesh blur رو در لحظه لودینگ اضافه کن» + بازخورد بعدی (دات‌ها
پایین/خارج تصویر):

**Backend:**
- `src/models/Banner.ts` — هم‌الگو با `Bank` (لیست ساده، Toggle
  فعال/غیرفعال، بدون DELETE سخت). فیلد `imageBlurDataUrl` مخصوص
  Mesh Blur.
- `src/lib/validations/banners.ts` (+ تست Validation کامل).
- `src/app/api/v1/banners/route.ts` (GET عمومی بدون Auth — هم
  Dashboard هم Storefront از همین یک منبع می‌خوانند، هم‌الگو با
  Social Links؛ POST با `SETTINGS_MANAGE`) و
  `src/app/api/v1/banners/[id]/route.ts` (PATCH با
  `SETTINGS_MANAGE`) — **بدون Permission جدید**، از `SETTINGS_MANAGE`
  موجود استفاده شد (طبق اصل «RBAC موجود را هرجا ممکن است دوباره
  استفاده کن»).
- `BANNER_IMAGES_FOLDER` در `cloudinary/config.ts` + `target:
  "banner-image"` جدید در `/api/v1/uploads/sign`.

**Mesh Blur (بند ۲۷-۳۰ Master Workflow):** به‌جای ساخت یک
Component سفارشی، از قابلیت بومی `placeholder="blur"` خود
Next.js Image استفاده شد. `imageBlurDataUrl` هنگام آپلود در
`banner-form-modal.tsx` تولید می‌شود: از همان تصویر Cloudinary
آپلودشده یک نسخه ۲۴px کاملاً تار با Transformation آنی Cloudinary
(`w_24,e_blur:1000,q_1,f_jpg`) گرفته می‌شود، Fetch و به Base64
تبدیل و در DB ذخیره می‌شود — یعنی Placeholder واقعاً رنگ‌های همان
تصویر است، نه یک خاکستری Generic.

**Dashboard:** صفحه جدید `/dashboard/settings/banners`
(`BannersManager` + `BannerFormModal`، هم‌الگو با Banks) — لیست،
افزودن/ویرایش با آپلود تصویر، Toggle فعال/غیرفعال، و دکمه بالا/پایین
برای جابه‌جایی `sortOrder` (Swap با آیتم مجاور). لینک از صفحه اصلی
تنظیمات اضافه شد.

**Storefront (`hero-slider.tsx`، بازطراحی کامل):**
- دیگر Mock ندارد — `banners` از Props می‌آید که `page.tsx` مستقیماً
  از DB می‌خواند (نه HTTP Fetch به API خودش — الگوی متداول Server
  Component). اگر هیچ بنر فعالی نباشد، چیزی رندر نمی‌شود
  (`return null`) — Empty State صادقانه.
- **`export const revalidate = 60`** روی `page.tsx` — بدون این،
  چون هیچ API پویا استفاده نمی‌شد، Next.js صفحه را کاملاً Static در
  زمان Build می‌ساخت و تغییرات Dashboard بدون Deploy مجدد دیده
  نمی‌شد. این یک Bug واقعی بود که قبل از Commit پیدا و رفع شد.
- Dot Indicator از حالت Overlay روی تصویر به یک ردیف مجزا **پایین و
  خارج از قاب تصاویر** منتقل شد (طبق بازخورد صریح).

تست‌ها: TS/ESLint/Vitest (۲۸۶ تست، ۹ تست جدید Validation
Banner)/Build همه سبز.

**دسته‌بندی‌های صفحه اصلی — فیچر کامل (Dashboard + Storefront):**
طبق درخواست کارفرما («تصویر مربعی اختیاری فقط سطح اول + تیک نمایش
در صفحه اصلی» + «ردیف دکمه‌های دسته‌بندی زیر Hero Slider، مثل
رفرنس اپ میوه/سبزیجات، با Auto-Scroll آرام اگر بیش از ۴ تا بود»):

- **مدل `Category`:** فیلدهای جدید `imageUrl`/`imagePublicId`/
  `imageBlurDataUrl` (هر سه اختیاری، Nullable) + `showOnHomepage`
  (Boolean، پیش‌فرض false). طبق کامنت داخل مدل، این فیلدها فقط
  برای دسته سطح اول (`parentId === null`) معنا دارند؛ این قانون در
  Mongoose Schema اجرا نمی‌شود (Cross-field Conditional Validator
  بومی ندارد) بلکه در لایه API.
- **اجرای قانون «فقط سطح اول» در API، نه فقط UI:** در
  `POST /api/v1/categories` اگر `parentId` ست شده باشد، این
  فیلدها همیشه `null`/`false` ذخیره می‌شوند صرف‌نظر از چیزی که
  Client فرستاده. در `PATCH /api/v1/categories/[id]` هم بعد از
  Merge نهایی، اگر `category.parentId` مقدار داشته باشد (چه از
  قبل در DB، چه از همین درخواست)، این فیلدها Force به `null`/
  `false` می‌شوند. یعنی حتی یک Client دستکاری‌شده هم نمی‌تواند این
  قانون را دور بزند.
- **`buildBlurDataUrl` به یک Util مشترک منتقل شد**
  (`src/lib/utils/build-blur-data-url.ts`) — قبلاً فقط داخل
  `banner-form-modal.tsx` بود؛ حالا هم Banner هم Category Image
  Uploader از همین یک تابع استفاده می‌کنند (بدون Duplicate Code).
- **`ImageCropModal` نسبت Aspect را Configurable شد** (Prop
  `aspect`/`aspectLabel`، پیش‌فرض همان ۳:۴ قبلی برای محصولات) — تا
  بدون Duplicate کردن کل Modal، برای تصویر مربعی (۱:۱) دسته‌بندی
  هم استفاده شود.
- **`CATEGORY_IMAGES_FOLDER`** در `cloudinary/config.ts` + هدف
  جدید `"category-image"` در `/api/v1/uploads/sign` (Permission:
  `CATEGORIES_CREATE`، از Permission موجود استفاده شد).
- **`category-form.tsx`:** بخش آپلود تصویر مربعی
  (`CategoryImageUploader`، کامپوننت جدید) + چک‌باکس «نمایش در
  صفحه اصلی» — هر دو فقط وقتی رندر می‌شوند که `parentId` خالی باشد
  (یعنی خودِ دسته‌بندی در حال ساخت/ویرایش سطح اول است)؛ اگر کاربر
  یک والد انتخاب کند، این بخش از UI ناپدید می‌شود (و در Submit هم
  اصلاً ارسال نمی‌شود).
- **API عمومی جدید `GET /api/v1/categories/homepage`:** بدون Auth
  (هم‌الگو با Banners/Social Links) — فقط دسته‌های سطح اول، فعال، و
  `showOnHomepage: true`، مرتب‌شده با `sortOrder`. جدا از
  `/api/v1/categories` موجود (که برای مدیریت کامل Dashboard است و
  عمداً دست‌نخورده و همچنان `CATEGORIES_READ` می‌خواهد).
- **`CategoryShortcuts` (Storefront):** کارت مربعی سفید + عنوان
  زیرش (طبق تصویر رفرنس میوه/سبزیجات کارفرما). اگر تعداد دسته‌ها
  صفر باشد، چیزی رندر نمی‌شود. اگر ≥۵ دسته باشد (یعنی «بیشتر از
  ۴»)، یک Auto-Scroll خیلی آرام با `requestAnimationFrame` فعال
  می‌شود که در برخورد به دو انتهای Scroll جهتش را برعکس می‌کند
  (رفت‌وبرگشتی، نه پرش ناگهانی به ابتدا). با `onPointerDown` کاربر
  Auto-Scroll موقت متوقف و با تأخیر ۲.۵ ثانیه بعد از رها کردن دوباره
  شروع می‌شود؛ Scroll دستی خودش از طریق Overflow بومی مرورگر (بدون
  کد اضافه) کار می‌کند. **نکته فنی RTL:** ظرف Scroll عمداً
  `dir="ltr"` است (رفتار `scrollLeft` در RTL بین مرورگرها ناهماهنگ
  است — همان مشکلی که در `HeroSlider` هم داشتیم)؛ آرایه دسته‌ها قبل
  از رندر Reverse می‌شود تا ترتیب بصری RTL طبیعی حفظ شود.
- **`page.tsx`:** دسته‌های صفحه اصلی مستقیماً از DB خوانده می‌شوند
  (هم‌الگو با Banners، نه HTTP Fetch به API خودش)، موازی با Banners
  (`Promise.all`)، و زیر `HeroSlider` رندر می‌شوند.

تست‌ها: TS/ESLint/Vitest (۲۹۲ تست، ۱۵ تست جدید Validation
Category)/Build همه سبز. دو Commit مجزا Push شدند.

**رفع باگ واقعی مهم (چک‌باکس «نمایش در صفحه اصلی»):** کارفرما
گزارش داد با وجود تیک‌زدن چک‌باکس، دسته‌بندی در صفحه اصلی نمایش
داده نمی‌شود و در ویرایش دوباره، چک‌باکس همیشه خاموش دیده می‌شود.
**علت پیدا شد:** صفحه
`(dashboard)/dashboard/categories/[id]/edit/page.tsx` مقادیر
`imageUrl`/`imageBlurDataUrl`/`showOnHomepage`/`sortOrder` را اصلاً
به Prop اولیه (`initial`) کامپوننت `CategoryForm` پاس نمی‌داد — فقط
`name`/`slug`/`parentId`/`isActive`. یعنی هر بار صفحه ویرایش باز
می‌شد، چک‌باکس با `false` مقداردهی اولیه می‌شد (بی‌ربط به مقدار
واقعی در DB)، و اگر کاربر بدون توجه دوباره Submit می‌کرد، این مقدار
غلط `false` را روی DB می‌نوشت و مقدار درست قبلی را پاک می‌کرد.
رفع شد: همه این فیلدها حالا در `initial` پاس داده می‌شوند.
همچنین محتمل بود بخشی از سردرگمی کارفرما به‌خاطر `revalidate = 60`
(ISR) صفحه اصلی هم بوده — تغییرات تا ۶۰ ثانیه دیرتر دیده می‌شوند.

**فیچر جدید: اولویت نمایش در صفحه اصلی.** تا الان هیچ UI ای برای
تنظیم `sortOrder` (که از قبل روی مدل بود و در Query صفحه اصلی هم
استفاده می‌شد) وجود نداشت. یک ورودی عددی «اولویت نمایش در صفحه
اصلی» به `category-form.tsx` اضافه شد — فقط وقتی چک‌باکس «نمایش در
صفحه اصلی» فعال باشد نمایش داده می‌شود (چون فقط در آن حالت معنا
دارد). عدد کوچک‌تر = نمایش زودتر (راست‌تر، طبق ترتیب RTL).

تست‌ها: TS/ESLint/Vitest (۲۹۲)/Build همه سبز. دو Commit مجزا
Push شدند.

**اصلاح جزئی CategoryShortcuts (کارفرما تأیید کرد باگ رفع شده،
بعد این دو مورد را دید):** سرعت Auto-Scroll از `0.4px`/Frame به
`0.15px`/Frame کم شد (آرام‌تر). تصویر داخل کارت‌ها از
`object-contain p-3` (که برای عکس‌های غیرمربعی مثل منظره/ساحل
حاشیه سفید ایجاد می‌کرد) به `object-cover` بدون Padding تغییر کرد
— تصویر کل کارت مربعی را پر می‌کند و اضافی‌اش با `overflow-hidden`
موجود روی خود کارت (از قبل بود) Crop می‌شود. تست‌ها:
TS/ESLint/Vitest (۲۹۲)/Build همه سبز.

**اصلاح دوم CategoryShortcuts:** طبق بازخورد کارفرما، تصاویر
«خیلی بزرگ» به‌نظر می‌رسیدند (نسخه قبلی بدون Padding بود، طبق
درخواست دور قبل). این‌بار: یک Inset ۶پیکسلی (`inset-1.5`) روی یک
Wrapper داخلی اضافه شد که خودش `rounded-xl overflow-hidden` است —
یعنی هم فاصله ۶px هم گوشه‌های گرد خودِ تصویر (نه فقط کارت بیرونی)
تأمین شد. **همچنین:** کارفرما گزارش داد Auto-Scroll «دیگه اصلاً
حرکت نمی‌کنه» با اینکه فقط خواسته بود «سرعتش کم بشه نه متوقف بشه».
علت را بررسی کردیم: شرط قبلی `categories.length >= 5` بود (برای
اجرای «اگر بیشتر از ۴ تا») — یک معیار Item-Count ثابت که به عرض
واقعی صفحه حساس نیست (در یک عرض، ۴ آیتم Overflow می‌شود؛ در عرضی
دیگر، ۵ آیتم جا می‌شود). این منطق با معیار درست‌تری جایگزین شد:
Loop همیشه اجرا می‌شود و فقط با Overflow واقعی مرورگر
(`scrollWidth > clientWidth`) حرکت می‌کند — دقیق‌تر از حدس‌زدن با
تعداد ثابت، و رفتار مطلوب («وقتی جا نمی‌شوند حرکت کن») را در همه
عرض‌ها به‌درستی تأمین می‌کند.

**فیچر جدید: تنظیمات ارسال + بنر ارسال رایگان صفحه اصلی.** طبق
درخواست صریح کارفرما («مثل تصویر فروشگاه میوه/سبزیجات یه بنر ارسال
رایگان بساز؛ اگه در دشبورد تعیین نکردیم، تو حتماً اضافه کن»):

- **مدل Singleton جدید `ShippingSettings`** (هم‌الگو دقیق با
  `DiscountSettings`): `freeShippingEnabled` (پیش‌فرض **false** —
  عمداً، تا Storefront هرگز بدون تصمیم صریح کارفرما یک وعده «ارسال
  رایگان» ساختگی نشان ندهد) + `freeShippingThreshold` (تومان،
  پیش‌فرض ۵۰۰,۰۰۰ فقط به‌عنوان مقدار شروع پیشنهادی در فرم، نه یک
  تصمیم کسب‌وکار واقعی از طرف من).
- API `GET`/`PATCH /api/v1/shipping-settings` (`SETTINGS_MANAGE`) +
  `logActivity` (هم‌الگو با DiscountSettings، چون این هم یک تنظیم
  مالی‌محور صفحه اصلی است).
- صفحه Dashboard جدید `/dashboard/settings/shipping` + لینک از
  ایندکس تنظیمات.
- Storefront: `FreeShippingBanner` — فقط وقتی رندر می‌شود که
  `freeShippingEnabled === true` باشد؛ زیر `CategoryShortcuts` در
  `page.tsx` (مقدار مستقیماً از DB خوانده می‌شود، هم‌الگو با
  Banner/Category، نه HTTP Fetch). رنگ عمداً Indigo برند (نه سبز
  رفرنس) برای هماهنگی بصری با بقیه Storefront.
- این تنظیم از FIX-004 به بعد واقعاً در سبد و سفارش اعمال می‌شود (بخش ۲).

تست‌ها: TS/ESLint/Vitest (۲۹۶ تست، ۴ تست جدید Validation
ShippingSettings)/Build همه سبز. دو Commit مجزا Push شدند.

**رفع باگ ریشه‌ای CategoryShortcuts (تلاش قبلی «اصلاح» Auto-Scroll
خودش اشتباه بود):** کارفرما گزارش داد تصاویر هنوز حرکت نمی‌کنند و
اولین دسته‌بندی‌ها به‌جای راست، انتهای Scroll هستند (باید به چپ
اسکرول می‌کرد تا آن‌ها را ببیند). علت: تلاش قبلی برای «حل ناهماهنگی
scrollLeft در RTL» با اجبار `dir="ltr"` روی ظرف Scroll + Reverse
کردن آرایه دسته‌ها اشتباه بود. طبق مشخصات استاندارد CSSOM View،
`dir="rtl"` طبیعی (بدون هیچ Override یا Reverse ای) خودش دقیقاً
رفتار درست را می‌دهد: `scrollLeft` از ۰ (لبه راست/شروع محتوا) تا
`-(scrollWidth - clientWidth)` (لبه چپ/پایان) منفی می‌شود — یعنی
با `scrollLeft` پیش‌فرض ۰، دسته اول از ابتدا در راست‌ترین جای دیده
می‌شود، بدون نیاز به هیچ Reverse. Auto-Scroll هم برای حرکت درست
باید به سمت منفی برود (`directionRef` اولیه از `1` به `-1` تغییر
کرد و مرزهای برخورد هم متناظر آن). این هم Reverse حذف شد هم منطق
جهت اصلاح شد — نه فقط یک Patch روی نشانه‌های ظاهری.

**اصلاح بنر ارسال رایگان:** آیکون از سمت چپ به راست منتقل شد (در
DOM اول آمد؛ چون صفحه RTL است، اولین فرزند Flex در راست می‌نشیند).
فونت‌ها کوچک‌تر شدند (`text-sm`→`text-xs`, `text-xs`→`text-[11px]`)
و Padding از `p-4` به `p-3.5` کم شد تا ارتفاع بنر بی‌جهت زیاد نشود
(طبق بازخورد صریح کارفرما).

تست‌ها: TS/ESLint/Vitest (۲۹۶)/Build همه سبز.

**رفع نهایی Auto-Scroll (سومین و آخرین تلاش — با تشخیص Runtime،
نه حدس):** کارفرما بعد از تلاش دوم گزارش داد باز هم کاملاً متوقف
است («قبلاً حرکت می‌کرد و سریع بود؛ حالا که خواستی آرومش کنی کلاً
متوقفش کردی»). ریشه هر دو شکست قبلی یکی بود: **فرض غلط درباره
Convention عددی `scrollLeft` در RTL** — تلاش اول فرض کرد باید با
`dir="ltr"` دور زد (اشتباه، باعث نمایش دسته اشتباه در ابتدا شد)،
تلاش دوم فرض کرد مشخصات استاندارد CSSOM View (`scrollLeft` منفی)
در عمل هم صادق است (اشتباه بود — این مرورگر خاص مقدار منفی را
Clamp به صفر می‌کرد، یعنی هیچ حرکتی هرگز ثبت نمی‌شد). **راه‌حل
نهایی: دیگر حدس نمی‌زنیم.** یک تابع `detectRangeSign` هنگام Mount
یک‌بار امتحان می‌کند `scrollLeft` را با ۲۰+ افزایش دهد؛ اگر واقعاً
تغییر کرد (Clamp نشد)، بازه معتبر `[0,+max]` است؛ وگرنه `[-max,0]`
امتحان می‌شود. این دقیقاً همان تکنیک صنعتی استاندارد
(Bootstrap RTL / jQuery scrollLeft fix) برای همین مشکل مستند است.
رفت‌وبرگشت Auto-Scroll هم با همین بازه تشخیص‌داده‌شده محاسبه
می‌شود، نه یک فرض ثابت. سرعت (`AUTO_SCROLL_PX_PER_FRAME = 0.15`)
دست‌نخورده ماند — طبق تأکید صریح کارفرما («فقط سرعتش رو کم کن»)،
هیچ تغییر دیگری در رفتار/فاصله اعمال نشد.

**اصلاح آیکون بنر ارسال رایگان:** آیکون Truck پیش‌فرض Lucide رو به
چپ طراحی شده؛ با `-scale-x-100` افقی Mirror شد تا رو به راست باشد.

تست‌ها: TS/ESLint/Vitest (۲۹۶)/Build همه سبز.

**Phase 4: Special Offers Carousel («شگفت‌انگیزها») — دور دوم بازخورد
دیداری اعمال شد (هنوز Mock).**

- **رنگ برند بخش:** `--sf-cherry` از قرمز آلبالویی سفارشی به دقیقاً
  Tailwind `rose-600`/`rose-50` تغییر کرد (`#e11d48`/`#fff1f2`).
  `SectionHeader` حالا `seeAllClassName` هم دارد (رنگ+سایز فونت لینک
  «مشاهده بیشتر» به‌طور کامل قابل بازنویسی — این بخش را کوچک‌تر و
  هم‌رنگ Cherry کرد).
- **باگ واقعی اندازهٔ متفاوت تصاویر (پیدا و رفع شد):** توضیح غلط
  دور قبل («مشکل از تصویر Mock بود») اشتباه بود. علت واقعی:
  `first:ps-0` روی اولین کارت فقط یک‌طرف Padding را حذف می‌کرد، پس
  عرض محتوای همان یک کارت بیشتر از بقیه می‌شد و چون تصویر با
  `aspect-[3/4]` وابسته به عرض بود، فقط همان کارت بلندتر دیده
  می‌شد. رفع شد با: (۱) حذف `first:ps-0` (همهٔ کارت‌ها Padding
  یکسان دارند)، (۲) اندازهٔ تصویر دیگر با `aspect-ratio` نسبی نیست،
  با پیکسل قطعی (`w-[128px] h-[171px] sm:w-[144px] sm:h-[192px]`)
  تعیین شده — دیگر به هیچ Padding/عرض اطراف وابسته نیست.
- **فلاش نوار سفید پایین صفحه هنگام Scroll (پیدا و رفع شد):** علت،
  ناهماهنگی پس‌زمینهٔ واقعی `<body>` (سفید، سراسری برای کل پروژه)
  با پس‌زمینهٔ خاکستری Storefront بود؛ وقتی نوار آدرس مرورگر موبایل
  هنگام Scroll جمع/باز می‌شود، ارتفاع Viewport لحظه‌ای تغییر می‌کند
  و این ناهماهنگی رنگ برای یک لحظه دیده می‌شد. رفع شد با: (۱)
  Selector جدید `body:has(> .storefront)` در `globals.css` که فقط
  برای صفحات Storefront پس‌زمینهٔ `<body>` را هم خاکستری می‌کند
  (Dashboard دست‌نخورده)، (۲) `min-h-screen` → `min-h-dvh` در
  Layout ریشهٔ Storefront (`(storefront)/layout.tsx`).
- **دور سوم بازخورد (تایمر/Progress Bar):** شمارش معکوس حالا
  `dir="ltr"` صریح دارد (بدون این، داخل صفحهٔ RTL ترتیب
  ساعت/دقیقه/ثانیه از راست‌به‌چپ می‌خواند و برعکس دیده می‌شود)، رنگش
  Cherry شد و چپ‌چین (`text-left`) قرار گرفت. Progress Bar: منطق
  برعکس شد — به‌جای «زمان باقی‌مانده» (که خالی می‌شد) حالا «زمان
  سپری‌شده» را نشان می‌دهد و به‌مرور پر می‌شود؛ پس‌زمینهٔ مسیر از
  `bg-gray-100` (که چون دقیقاً هم‌رنگ بک‌گراند صفحه بود عملاً نامرئی
  می‌شد و طول واقعی نوار مشخص نبود) به `--sf-cherry-soft` (صورتی
  کم‌رنگ، همیشه قابل‌دیدن) تغییر کرد.

تست‌ها: TS/ESLint/Vitest (۲۹۸ تست)/Build همه سبز.

**Phase 4 تأیید شد ✅ → شروع Phase 5: Latest Products Carousel
(«جدیدترین محصولات»).**

- **Refactor مهم:** `AmazingOfferCard` حذف شد و به یک کامپوننت
  عمومی‌تر تبدیل شد: `ProductCard` (`product-card.tsx`) — کارت
  مشترک برای همهٔ ردیف‌های محصول صفحه اصلی (بند ۷/۱۶ Master
  Workflow: از Duplicate خودداری کن). فیلد قیمت هم دیگر
  `discountType`/`discountValue` نیست؛ مستقیم `basePrice`/
  `finalPrice` (دقیقاً هم‌شکل با چیزی که Route فعلی ادمین هم
  Serialize می‌کند).
- `ProductCardData.amazingOffer?: { startAt; endAt } | null` —
  اختیاری. وقتی پر باشد برچسب «پیشنهاد شگفت‌انگیز» + Progress Bar +
  تایمر نمایش داده می‌شوند؛ وقتی نباشد، همان سه عنصر با کلاس
  Tailwind `invisible` (نه `hidden`) پنهان می‌شوند — یعنی فضایشان
  همچنان رزرو می‌ماند و ارتفاع کارت‌ها هیچ‌وقت به‌هم نمی‌خورد، حتی
  در ردیفی که بعضی محصولات هم‌زمان شگفت‌انگیز هستند و بعضی نه (طبق
  درخواست صریح کارفرما). `AmazingOffersSection` هم به همین
  `ProductCard` سوییچ شد (`amazingOffer` همیشه پر).
- `LatestProductsSection` (`latest-products-section.tsx`): هدر با
  آیکون `Clock` (رنگ آبی `--sf-accent`) ولی طبق درخواست صریح
  کارفرما فونت‌های هدر (عنوان + «مشاهده بیشتر») مشکی‌اند
  (`text-black`) — بر خلاف «شگفت‌انگیزها» که کاملاً Cherry است.
  داده Mock عمداً یک آیتم (`mock-l2`) هم‌زمان `amazingOffer` دارد تا
  سناریوی محصول «هم جدید هم شگفت‌انگیز» را نشان دهد؛ بقیه ندارند.
  `seeAllHref` موقتاً به `/products/latest` اشاره می‌کند (صفحه هنوز
  طراحی نشده).

تست‌ها: TS/ESLint/Vitest (۲۹۸ تست)/Build همه سبز.

**Phase 5 تأیید شد ✅ → یک دور بازخورد + اضافه‌شدن Phase 7: Best
Sellers Carousel («پرفروش‌ترین‌ها») زودتر از ترتیب اصلی برنامه
(طبق دستور صریح کارفرما).**

- `ProductCard`: بج درصد تخفیف حالا همیشه در DOM هست (حتی وقتی
  تخفیفی نیست، با `invisible` پنهان) — قبلاً وقتی تخفیف نبود این
  بج اصلاً Render نمی‌شد، ردیف قیمت تک‌فرزند می‌شد و
  `justify-between` دیگر قیمت را به چپ نمی‌چسباند (قیمت به‌جای چپ،
  راست می‌افتاد). این باگ روی همهٔ کارت‌های «ساده» (بدون تخفیف) در
  ردیف‌های جدیدترین‌ها/پرفروش‌ترین‌ها دیده می‌شد.
- عنوان بخش «جدیدترین محصولات» → «جدیدترین‌ها».
- فاصلهٔ بالای دو بخش «شگفت‌انگیزها» و «جدیدترین‌ها» (و حالا
  «پرفروش‌ترین‌ها») از عنصر بالایی ۱۲px بیشتر شد: `pt-5` (۲۰px) →
  `pt-8` (۳۲px).
- `BestSellersSection` (`best-sellers-section.tsx`): دقیقاً هم‌شکل
  `LatestProductsSection` (همان `ProductCard`، هدر مشکی، فقط آیکون
  `TrendingUp` به‌جای `Clock`). `seeAllHref` موقتاً به
  `/products/best-selling` اشاره می‌کند.
- **ترتیب صفحه اصلی** طبق درخواست صریح کارفرما عوض شد: شگفت‌انگیزها
  → پرفروش‌ترین‌ها → جدیدترین‌ها (پرفروش‌ترین‌ها زودتر از
  جدیدترین‌ها می‌آید، برخلاف ترتیب اولیهٔ برنامه‌ریزی‌شده در بخش ۵).

تست‌ها: TS/ESLint/Vitest (۲۹۸ تست)/Build همه سبز.

**Phase 9: Footer — انجام شد (زودتر از ترتیب اصلی، طبق دستور صریح
کارفرما؛ Phase 6/2 هنوز کار نشده‌اند).**

- `Footer` (`footer.tsx`): نام فروشگاه + تگ‌لاین، ردیف آیکون
  شبکه‌های اجتماعی، لینک‌های سریع (درباره ما/تماس با ما/سوالات
  متداول/قوانین و مقررات — موقتاً به مسیرهای هنوز طراحی‌نشده)،
  نماد اعتماد الکترونیکی (اینماد، کد رسمی؛ قبلاً Placeholder بود)، خط کپی‌رایت.
- **آیکون‌های شبکه‌های اجتماعی داده‌محورند، نه Mock:** چون قابلیت
  Social Links در Backend/Dashboard از قبل کامل و آماده است
  (`SocialLinks` Model + `getSocialLinks()`)، طبق بند ۱۳ Master
  Workflow («فقط جایی Mock بزن که API واقعی آماده نیست») مستقیم به
  DB وصل شد — نه Mock. `page.tsx` مثل بنرها/دسته‌بندی‌ها مستقیم
  `getSocialLinks()` را می‌خواند، فقط پلتفرم‌هایی که هم `isActive`
  و هم `url` غیرخالی دارند فیلتر و به `Footer` پاس داده می‌شوند.
  **نکته مهم برای بررسی:** اگر فعلاً در Dashboard → تنظیمات →
  شبکه‌های اجتماعی هیچ پلتفرمی فعال/دارای URL نباشد، ردیف آیکون‌ها
  اصلاً نمایش داده نمی‌شود (رفتار عمدی، نه باگ) — برای دیدن
  آیکون‌ها باید حداقل یکی را از همان‌جا فعال کنید.
- `social-icons.tsx`: چون Lucide اصلاً برای Rubika/Eitaa (و اکثر
  شبکه‌های اجتماعی دیگر) آیکون ندارد، ۵ SVG ساده و مستقل نوشته شد
  (Instagram, Telegram, WhatsApp, Rubika, Eitaa) — بازسازی
  ساده‌شدهٔ شکل کلی هر اپ، نه کپی دقیق لوگوی رسمی؛ اگر بعداً فایل
  SVG رسمی برند در اختیار باشد، به‌راحتی جایگزین می‌شود.

تست‌ها: TS/ESLint/Vitest (۲۹۸ تست)/Build همه سبز.

**دور بازخورد Footer:**

- `social-icons.tsx`: کارفرما فایل SVG رسمی Instagram/Telegram/
  WhatsApp/Eitaa را فرستاد (svgrepo.com) — جایگزین نسخهٔ دستی قبلی
  شد (مسیرهای دقیق همان فایل‌ها، فقط رنگ ثابت با `currentColor`
  عوض شد). Rubika چون فایل رسمی نداشت همچنان بازسازی ساده‌شدهٔ
  خودمان است.
- عنوان Footer: «فرش سقطچی» → «فروشگاه اینترنتی فرش سَقَطچی».
- مارجین بالای Footer (`mt-8` → `mt-3`، یعنی ۳۲px → ۱۲px).
- عنوان/زیرعنوان راست‌چین شدند (`text-center` → `text-right`)؛
  سایز زیرعنوان (`text-sm` → `text-xs`) و سایز لینک‌های سریع
  (`text-sm` → `text-xs`) کوچک‌تر شدند.

تست‌ها: TS/ESLint/Vitest (۲۹۸ تست)/Build همه سبز.

**Phase 8: ردیف ویژگی‌ها + کارت «درباره ما» — انجام شد.**

- `FeaturesRow` (`features-row.tsx`): ۴ ویژگی Static (پشتیبانی،
  پرداخت در محل، ضمانت اصالت، ارسال سراسری) — محتوای گرید مثل
  رفرنس بصری کارفرما، اما رنگ آیکون‌ها آبی برند خودمان
  (`--sf-accent`) است، نه سبز رفرنس (آن فقط الگوی چیدمان بود).
  «تازگی تضمینی»/«همان‌روز» رفرنس (مخصوص میوه/سبزی) با «ضمانت
  اصالت»/«ارسال سراسری» مناسب فرش جایگزین شد تا با
  `FreeShippingBanner` هم تکراری نباشد.
- `AboutUsCard` (`about-us-card.tsx`): **داده واقعی**، نه Mock —
  چون Dashboard → تنظیمات → درباره ما از قبل کامل بود
  (`getAboutUs()`)، `page.tsx` مثل Footer/بنرها مستقیم از DB
  می‌خواند. متن با `line-clamp-3` خلاصه می‌شود؛ «بیشتر بدانید» به
  همان `/about` که لینک «درباره ما» در Footer هم اشاره می‌کند.
  پس‌زمینهٔ تیره از `--sf-ink` (نه رنگ جدید اختیاری).
- طبق دستور صریح کارفرما، سایز فونت هیچ‌جای این دو کامپوننت از
  بقیهٔ صفحه بزرگ‌تر نیست (برخلاف رفرنس بصری که تیترهای درشت‌تری
  داشت).
- مارجین بالای Footer دوباره بازبینی شد: `mt-3` (۱۲px) → `mt-6`
  (۲۴px).

تست‌ها: TS/ESLint/Vitest (۲۹۸ تست)/Build همه سبز.

**دور بازخورد ریز (FeaturesRow/AboutUsCard/Footer):**

- `AboutUsCard`: سایز متن و لینک «بیشتر بدانید» کوچک‌تر شد
  (`text-sm` → `text-xs`).
- `FeaturesRow`: ترتیب چهار آیتم طبق دستور صریح کارفرما برعکس شد —
  راست‌به‌چپ حالا: ارسال سراسری، پرداخت در محل، اصالت اصل بودن
  (تغییر نام از «ضمانت اصالت»)، پشتیبانی. آیکون کامیون با
  `-scale-x-100` افقی Flip شد تا سمتش به چپ باشد.
- `Footer`: زیرعنوان یک درجه کم‌رنگ‌تر و کوچک‌تر شد
  (`text-xs`/`60%` → `text-[11px]`/`50%`).

تست‌ها: TS/ESLint/Vitest (۲۹۸ تست)/Build همه سبز.

**⚠️ تغییر مسیر: کاربر یک Master Prompt مستقل جدید داد — «Product
Details Page» (نه ادامه توالی قبلی Homepage). طبق دستور صریح، فعلاً
فقط همین صفحه پیش می‌رود؛ توالی Homepage (Phase 2 دسکتاپ هدر و بقیه)
متوقف و منتظر دستور بعدی کارفرماست.**

**Product Details — Phase 1 (Top Bar + Gallery تصویر) انجام شد:**

- Route جدید `src/app/(storefront)/products/[slug]/page.tsx` —
  Server Component، فقط محصول `status: "published"` را با
  `getProductDetailBySlug` می‌خواند (مستقیم از DB، هم‌الگو با
  `homepage-products.ts`)؛ محصول ناموجود/غیرمنتشر → `notFound()`.
  طبق دستور صریح Master Prompt، فقط Top Bar + Gallery رندر می‌شوند؛
  عنوان/قیمت/Variant/افزودن به سبد/توضیحات/محصولات مرتبط/نظرات
  عمداً خارج از این فاز‌اند.
- `src/lib/storefront/get-product-detail.ts`: `select("title
  images")` — فقط فیلدهای لازم همین فاز.
- `src/components/storefront/product-top-bar.tsx`: فقط دو اکشن
  (بازگشت + اشتراک‌گذاری با Web Share API، Fallback به کپی
  Clipboard) — طبق «Do not invent unnecessary actions»؛ بدون عنوان
  محصول (چون Title جزو این فاز نیست).
- `src/components/storefront/product-image-gallery.tsx` +
  `src/lib/storefront/product-gallery-math.ts` — طراحی اولیه
  Progress-based (درگ عمودی برای باز/بسته‌کردن ارتفاع ۴۰vh↔۶۰vh) که
  بعداً کامل بازطراحی شد (نگاه کنید بلوک «بازطراحی» زیر برای طراحی
  فعلی).
- **محدودیت مستندشده (هنوز پابرجاست):** مدل `Product`/`Product.images`
  فیلد `imageBlurDataUrl` ندارد (برخلاف Banner/Category) — پس Mesh
  Blur واقعی داده‌محور فعلاً ممکن نیست. `get-product-detail.ts` همیشه
  `blurDataUrl: null` برمی‌گرداند؛ گالری به‌جایش یک Placeholder
  سبک (`animate-pulse` با گرادیان خاکستری روشن) نشان می‌دهد. افزودن
  این فیلد به مدل + تغییر جریان آپلود `ProductImageUploader` در
  Dashboard یک تصمیم معماری جداست — منتظر اجازه صریح کارفرما.

**بازطراحی کامل گالری تصویر (به درخواست صریح کارفرما، جایگزین طراحی
Progress-based بالا):**

- طراحی جدید: بدون کانتینر/بک‌گراند سفید (فقط خود تصاویر گوشه‌گرد،
  بی‌بک‌گراند). اگر یک تصویر باشد، در وسط کانتینر (حداکثر ۶۰٪ عرض
  آن) قرار می‌گیرد؛ اگر بیشتر از یک تصویر باشد، یک لیست افقی
  اسکرول‌شونده Native (نه Pointer دستی) نمایش داده می‌شود — تصویر
  اول در سمت چپ (`dir="ltr"`، هم‌الگو با `HeroSlider`، تا در صفحه
  RTL هم چیدمان طبیعی از چپ شروع شود) و بقیه با `gap` در ادامه.
- **Focus مشترک بین همه تصاویر (نه فقط تصویر Tap‌شده — به درخواست
  صریح کارفرما، جایگزین طراحی قبلی که Focus فقط برای همان یک اسلاید
  بود):** ضربه‌زدن (Tap با آستانه جابه‌جایی ۶px تا بعد از
  اسکرول/Pinch/Pan با انگشت به‌اشتباه Tap تشخیص داده نشود) روی هر
  تصویری، همه تصاویر گالری را با هم «Focus» می‌کند (State مشترک
  `isFocused: boolean`، نه `focusedIndex` جداگانه): عرض همه اسلایدها
  با هم تا `min(80vw, 90%)` بزرگ می‌شود (۸۰٪ عرض صفحه گوشی، هرگز
  بیشتر از ۹۰٪ عرض خود کانتینر — تا در Desktop/`sm:max-w-md` سرریز
  نشود)، ارتفاع هرکدام به‌خاطر `aspect-[3/4]` خودش به همان نسبت رشد
  می‌کند (بدون محاسبه دستی JS).
- **باگ رفع‌شده #۱ (طبق اسکرین‌شات کارفرما — تصویر Focus‌شده نصفش
  بیرون از دید می‌ماند):** قبلاً مقصد اسکرول با
  `scrollIntoView(center)` *بعد از* شروع Transition عرض محاسبه
  می‌شد — چون اندازه‌گیری زنده DOM وسط یک CSS Width Transition هنوز
  به مقدار نهایی نرسیده، محاسبه بر اساس عرض ناقص/اولیه انجام
  می‌شد و نتیجه اشتباه از آب درمی‌آمد. رفع شد با محاسبه مقصد از
  روی فرمول عرض *نهایی* (نه اندازه‌گیری زنده) — توابع خالص جدید در
  `product-gallery-math.ts`: `getFocusedSlideWidthPx`،
  `getSlideOffsetLeftPx`، `getTrackContentWidthPx`،
  `shouldAlignSlideToRightEdge`، `getEdgeAlignedScrollLeft`،
  `clampScrollLeft`. دیگر Center نمی‌کند — Align به همان لبه‌ای
  (راست یا چپ) که تصویر Tap‌شده *قبل* از رشد از آن سمت دید (Track)
  بیرون‌زده بود (`shouldAlignSlideToRightEdge` بر اساس
  `getBoundingClientRect` اندازه‌گیری‌شده پیش از تغییر State، نه
  بعدش)؛ اگر از قبل کامل داخل دید بود، نزدیک‌ترین لبه بر اساس مرکز
  انتخاب می‌شود.
- **باگ رفع‌شده #۲ (طبق گزارش کارفرما — با ۳ اسلاید، Tap روی
  سومی/آخرین باعث می‌شد دومی وسط بیاید، نه سومی):** علت،
  `track.scrollTo({left, behavior:"smooth"})` *بومی* بود که هم‌زمان
  با شروع Tap صدا زده می‌شد — در همان لحظه `track.scrollWidth` هنوز
  کوچک بود (Transition عرض تازه شروع شده)، پس مرورگر مقصد را همان
  لحظه به حداکثر *فعلی* (کوچک) Clamp می‌کرد و دیگر با رشد بعدی عرض
  آن Clamp را دوباره حساب نمی‌کرد — نتیجه یک Undershoot دائمی بود،
  بیشتر برای اسلایدهای آخر (بیشترین فاصله لازم). رفع شد با یک
  انیمیشن اسکرول *دستی* (`animateScrollTo` با
  `requestAnimationFrame`، تابعی جدا از خودِ Component تا قانون
  Purity ESLint — «Cannot call impure function during render» —
  رعایت شود): هر فریم `track.scrollLeft` را نسبت به
  `track.scrollWidth` *تازه‌خوانده‌شده* همان لحظه Clamp می‌کند؛ چون
  هم‌مدت با Transition عرض CSS است (`FOCUS_SCROLL_ANIMATION_MS` =
  `duration-500`)، در فریم آخر عرض کاملاً رشد کرده و دیگر Clamp
  نمی‌شود. توابع خالص جدید: `easeOutCubic`،
  `getInterpolatedScrollLeft`.
- **Tap دوباره روی هر تصویری، وقتی همه Focus‌اند، همه را با هم
  می‌بندد:** فرقی نمی‌کند خود همان تصویر Zoom‌شده باشد یا نه — این
  Tap همیشه هم `isFocused` را `false` می‌کند هم هر Zoom فعالی را پاک
  می‌کند (`setZoom(null)`)، یعنی «بازگشت کامل به حالت اولیه». فقط در
  حالت عادی (هیچ‌کس Focus نیست) و روی تصویری که خودش الان Zoom‌شده،
  اولین Tap استثنائاً فقط همان Zoom را می‌بندد بدون Focus‌کردن همه
  (رفتار مرسوم Viewer عکس، تا کاربر نتواند با یک Tap ساده از حالت
  Zoom مستقیم به Focus کل گالری بپرد).
- **باگ رفع‌شده (بعد از تأیید اولیه، طبق اسکرین‌شات کارفرما):** ردیف
  Flex گالری بدون `items-start` از Stretch پیش‌فرض Flexbox رنج
  می‌برد — همه اسلایدها با ارتفاع بلندترین (اسلاید Focus‌شده) کشیده/
  برش می‌خوردند. با افزودن `items-start`، هر اسلاید فقط با عرض/نسبت
  خودش (`aspect-[3/4]`) ارتفاع می‌گیرد.
- **Pinch-Zoom-and-Pan واقعی (جایگزین طراحی اولیه که Pinch را معادل
  Focus می‌گرفت — به درخواست صریح کارفرما):** ژست دو‌انگشتی روی یک
  تصویر دیگر باعث Focus‌شدن/تغییر Layout آن نمی‌شود؛ به‌جایش خودِ
  محتوای تصویر *داخل همان کانتینر* (چه در حالت عادی ۶۰٪ چه
  Focus‌شده ۸۰vw، مستقل از این‌که Focus مشترک فعال است یا نه) با
  `transform: translate() scale()` روی خود `<Image>` بزرگ‌نمایی
  می‌شود (Scale بین ۱ تا ۳، `clampZoomScale`). وقتی Scale > ۱، با
  یک انگشت می‌توان تصویر را در همان کانتینر Pan/جابه‌جا کرد تا نقاط
  مختلف دیده شود — جابه‌جایی همیشه با `clampPanOffsetPx` محدود به
  لبه‌های تصویر است (فرمول `containerSize*(scale-1)/(2*scale)`،
  بدون فاصله خالی). وقتی تصویری Zoom‌شده، اسکرول افقی خود گالری
  موقتاً `overflow-hidden` می‌شود تا با Pan یک‌انگشتی تداخل نکند.
- **بازنشانی با اسکرول صفحه:** اسکرول *صفحه* (نه خود گالری، تشخیص با
  `window.scrollY`) رو‌به‌پایین (≥۴px نسبت به لحظه Focus/Zoom‌شدن —
  `shouldResetFocusOnScroll`) هم Focus و هم Zoom را بازنشانی می‌کند؛
  اسکرول رو‌به‌بالا تأثیری ندارد.
- منطق قدیمی Progress-based (درگ عمودی ارتفاع + Swipe تک‌تصویری با
  Pointer دستی + Dot Indicator) کامل حذف شد — دیگر بخشی از طراحی
  فعلی نیست. `product-gallery-math.ts` توابع خالص دارد:
  `getTouchDistance`، `shouldResetFocusOnScroll`، `clampZoomScale`،
  `getMaxPanOffsetPx`، `clampPanOffsetPx`، `getFocusedSlideWidthPx`،
  `getSlideOffsetLeftPx`، `getTrackContentWidthPx`،
  `shouldAlignSlideToRightEdge`، `getEdgeAlignedScrollLeft`،
  `clampScrollLeft`، `easeOutCubic`، `getInterpolatedScrollLeft` +
  ثابت‌های مرتبط.
- بدون کتابخانه انیمیشن جدید — فقط CSS Transition روی `width`/
  `transform` + یک انیمیشن اسکرول دستی با `requestAnimationFrame`
  (نه `Element.scrollTo` بومی — نگاه کنید باگ #۲ بالا برای دلیل).
  برای رعایت React Compiler ESLint Rule Purity («Cannot call impure
  function during render»)، تابع `animateScrollTo` (که
  `performance.now`/`requestAnimationFrame` صدا می‌زند) عمداً
  *بیرون* از بدنه Component تعریف شده، نه یک تابع داخلی؛ و برای
  («Cannot access refs during render»)، تصمیم Transition زنده/نرم
  روی Transform Pinch-Zoom با یک State جدا (`isLiveGesture`) گرفته
  می‌شود، نه خواندن مستقیم Ref حین Render.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۹ تست در
  `product-gallery-math`)، Build ✅.

**Top Bar — دکمه علاقه‌مندی، کنار دکمه اشتراک‌گذاری:**

- **`ProductFavoriteButton`** (`src/components/storefront/product-favorite-button.tsx`):
  دکمه قلب Toggle، Optimistic UI. مدل جدید `Favorite` (`user`+`product`،
  Index یکتا) + `POST /api/v1/favorites/toggle`
  (`requireAuthenticatedUser`، هم‌الگو با Auth خود `Cart` — بدون
  Permission خاص RBAC چون منبع متعلق به خود کاربر است). این مدل/API
  از قبل در بند «In Progress» CLAUDE.md به‌عنوان زیرساخت مورد انتظار
  خودِ Storefront مستند بود، نه یک تصمیم معماری تازه. علاقه‌مندی
  مهمان روی دستگاهش می‌ماند (FIX-020، بخش ۲). وضعیت اولیه (`initialIsFavorite`) در خودِ
  `page.tsx` (Server Component) با `getIsProductFavorited` +
  `getCurrentUser` خوانده می‌شود — بدون Round-trip اضافه از Client.
  رنگ حالت Favorite‌شده: `--sf-cherry` (هم‌رنگ Badge تخفیف، نه رنگ
  تازه).
- **نمودار ساختگی قیمت حذف شد (FIX-001)؛** نمودار واقعی: FIX-022، بخش ۲.
  `no-fake-data-guard.test.ts` ورود داده ساختگی به Storefront را رد می‌کند.
- **نکته:** پاپ‌آپ داخل عنصر دارای `backdrop-filter` (مثل Top Bar) باید
  Portal شود، وگرنه `fixed` نسبت به همان نوار محاسبه می‌شود.
- بند «Do NOT design or implement: ... Wishlist» در Docstring
  `page.tsx` مربوط به فاز اولیه صفحه جزئیات محصول بود؛ کارفرما صریحاً
  دستور بعدی داد این دکمه اضافه شود — override همان محدودیت فاز
  اول، نه نقض قانون «بدون تأیید من به ماژول بعدی نرو» (چون خودِ
  تأیید/دستور صریح بود).
- صفحه کامل `/favorites` (لیست علاقه‌مندی‌ها که Bottom Nav به آن لینک
  می‌دهد) هنوز ساخته نشده — فقط Toggle/وضعیت تکی روی همین صفحه
  محصول کار می‌کند. این هم یک ماژول جداست، هنوز تأییدنشده.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۲۲ تست کل پروژه — ۵ تست
  `favorites` Validation + ۴۹ تست
  `product-gallery-math`)، Build ✅.

**Product Details — Phase 2 (عنوان + قیمت) انجام شد:**


- `src/components/storefront/product-info-header.tsx`: فقط عنوان
  (`h1`) + قیمت — Variant/ویژگی/موجودی/افزودن به سبد/توضیحات/
  محصولات مرتبط/نظرات عمداً خارج از Scope (طبق همان محدودیت Phase 1).
- قیمت با `pickRepresentativeVariant` (تابع صادرشدهٔ
  `homepage-products.ts`، بدون Duplicate) — ارزان‌ترین Variant فعال/
  موجود، هم‌الگو با محاسبه صفحه اصلی. این یک قیمت «نماینده/شروع»
  است، نه انتخاب واقعی کاربر (که ماژول جداست).
- Refactor کوچک بدون Breaking Change: تابع مشترک جدید
  `computeDisplayDiscountPercent` در `pricing.ts` (۴ تست) — فرمول
  درصد تخفیف که قبلاً فقط Inline در `ProductCard` بود، حالا در یک
  جا؛ `ProductCard` هم به همین تابع مشترک وصل شد تا Duplicate نماند.
- `get-product-detail.ts`: `select()` به `variants` هم گسترش یافت؛
  فیلد جدید `price: {basePrice, finalPrice} | null` روی
  `ProductDetailData`.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۳۷۳ تست، ۴ تست جدید)،
  Build ✅.

**Bottom Sheet (`bottom-sheet-math.ts`، مصرف‌کننده: `StorefrontSheet`):**
`clampDragOffsetPx` و `shouldDismissBottomSheet` (آستانه = بزرگ‌ترِ ۳۰٪
ارتفاع Sheet یا ۸۰px).

**Product Details — بقیه صفحه (قیمت/موجودی + Variant + تعداد + توضیحات + افزودن به سبد)، مطابق رفرنس کارفرما با تغییرات مرتبط با فرش:**

رفرنس کارفرما یک اسکرین‌شات صفحه محصول میوه‌فروشی بود (قیمت/موجودی،
انتخاب واحد فروش، Stepper تعداد، توضیحات، نوار پایین چسبان افزودن
به سبد). طبق دستور صریح («تغییرات جزئی مرتبط با فرش»، نه کپی کامل):

- **`ProductInfoHeader`** بازنویسی شد: فقط Category Chip (از
  `product.category` Populate‌شده) + عنوان. قیمت از این‌جا حذف شد
  (به `ProductPurchasePanel` منتقل شد، چون حالا به Variant
  انتخاب‌شده وابسته است، نه یک عدد ثابت).
- **`ProductPurchasePanel`** (Client، هماهنگ‌کننده State مشترک —
  `selectedVariantId` + `quantity`):
  - کارت قیمت/موجودی: قیمت نهایی + Badge تخفیف + قیمت خط‌خورده +
    مبلغ صرفه‌جویی + نقطه/برچسب موجودی (سبز «موجود در انبار» /
    خاکستری «ناموجود»).
  - **`ProductVariantSelector`**: Pill تخت، برچسبش دقیقاً `unit`
    خودِ Variant (چیزی که هنگام ثبت محصول وارد شده، مثلاً «۱۲
    متری») — **نسخه اولیه اشتباه بود** (نگاه کنید بلوک اصلاح زیر).
    عمداً Pill تخت، نه Matrix رنگ×اندازه — رفرنس هم همین سطح
    سادگی را دارد (۲ گزینه تخت)، Matrix یک بازطراحی بزرگ‌تر بود، نه
    «تغییر جزئی». فقط وقتی بیش از ۱ Variant باشد رندر می‌شود.
  - **`ProductQuantityStepper`**: +/- (دکمه «+» طبق RTL در DOM
    آخرین فرزند تا واقعاً سمت چپ دیده شود، مطابق رفرنس) + «مبلغ
    این انتخاب» زنده (`computeSelectionTotal`). «+» در `stock`
    Variant انتخاب‌شده غیرفعال می‌شود؛ انتخاب Variant تازه، تعداد
    را به ۱ برمی‌گرداند (موجودی جدید ممکن است کمتر از تعداد قبلی
    باشد).
  - **`ProductAddToCartBar`**: نوار پایین چسبان — «مبلغ قابل
    پرداخت» + دکمه افزودن به سبد، به `POST /api/v1/cart/items`
    **واقعی** وصل (نه Mock — همان Route/Model Cart که از قبل کامل
    بود). خطای برگشتی خودِ API (مثلاً «موجودی کافی نیست…») مستقیم
    نمایش داده می‌شود؛ ۴۰۱ (مهمان) → هدایت به `/login`؛ موفقیت →
    بازخورد کوتاه «افزوده شد» (هم‌الگو با بازخورد کپی‌شدن لینک در
    `ProductTopBar`).
  - توابع خالص جدید در `product-purchase-math.ts`: `clampQuantity`،
    `computeSelectionTotal`، `getVariantDisplayLabel` (۱۲ تست).
- **`ProductDescriptionCard`**: فقط اگر `product.description`
  (فیلد واقعی، متن آزاد) مقدار داشته باشد رندر می‌شود؛ `page.tsx`
  خودش این شرط را چک می‌کند، نه یک حالت خالی داخل Component.
- **عمداً اضافه نشد (طبق دستور صریح کارفرما، بعداً در فازهای جدا اضافه شد/می‌شود):**
  - `technicalDescription` (متن آزاد فنی) — در فاز بعدی‌تر اضافه شد
    (نگاه کنید `ProductTechnicalNotes` پایین‌تر در این سند).
  - «محصولات مشابه» و «همراه با این محصول خریده شده است» — در فاز
    بعدی‌تر اضافه شدند (نگاه کنید `RelatedProductsCarousel`
    پایین‌تر). نظرات/ریتینگ هنوز اضافه نشده‌اند — کارفرما گفت آن دو
    فاز جداگانه‌اند.
  - «خاستگاه» (مثل رفرنس میوه‌فروشی) — نه `Product` نه
    `Brand`/`Category` هیچ فیلد مکان/خاستگاهی دارند؛ اختراع نشد.
  - Badge نوع «پرفروش»/«فصلی» رفرنس — «فصلی» هیچ معادلی در مدل
    فرش ندارد؛ «پرفروش» یک رتبه‌بندی محاسبه‌شده از Orderهاست (نه
    فیلد ذخیره‌شده روی Product)، افزودنش به این صفحه یک Query/تصمیم
    جداست، اختراع نشد.
- **`get-product-detail.ts` گسترش یافت:** `category` (Populate
  `name`)، `description`، `variants` کامل (نه فقط نماینده — هرکدام
  با `colorName`/`colorHex` از Populate `variants.colorId`،
  `attributes`، `finalPrice` محاسبه‌شده)، `defaultVariantId`. `price`
  نماینده قبلی برای Render اول نگه داشته شد.
- **`StorefrontChrome`** (کامپوننت Client جدید، جایگزین رندر مستقیم
  `MobileBottomBar` در `layout.tsx`): تصمیم نمایش/عدم‌نمایش نوار
  پایین سراسری بر اساس مسیر — در `/products/*` مخفی می‌شود (و فضای
  `pb-[76px]` رزروشده هم حذف می‌شود) چون آن صفحه نوار پایین چسبان
  اختصاصی خودش را دارد (`ProductAddToCartBar`)، دقیقاً مطابق رفرنس
  کارفرما که هیچ Tab Bar سراسری در پایین صفحه محصول نداشت.
  `MobileBottomBar` خودش تغییری نکرد.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۴۲ تست کل پروژه)،
  Build ✅.

**اصلاح Product Details طبق بازخورد کارفرما (نسخه اولیه چند مشکل داشت):**

- **باگ رفع‌شده — فاصله بزرگ بی‌معنی بین Stepper تعداد و کارت
  توضیحات:** علتش این بود که فضای رزروشده برای نوار پایین چسبان
  (`h-24`) *داخل* `ProductPurchasePanel` گذاشته شده بود — یعنی بین
  Stepper تعداد و کارت توضیحات (که *بعد* از پنل رندر می‌شود)، نه
  لزوماً بعد از *آخرین* بخش صفحه. رفع شد با انتقال آن فضا
  (`pb-24`) به ریشه خودِ `page.tsx` — حالا هرچه آخرین بخش واقعی
  صفحه باشد (با/بدون توضیحات)، فقط زیر همان یکی رزرو می‌شود.
- **اصلاح Pill انتخاب واحد فروش (اشتباه نسخه قبلی):** برچسب Pill
  رنگ+ویژگی‌ها را نشان می‌داد (مثلاً «فیلی — ۲/۵ متر — ۳/۵ متر»)؛
  کارفرما گفت باید دقیقاً خودِ `unit` باشد (مثلاً «۱۲ متری») — چیزی
  که موقع ثبت محصول وارد شده. `getVariantDisplayLabel` حذف شد؛
  `ProductVariantSelector` مستقیم `variant.unit` را نشان می‌دهد.
- **`ProductVariantDetails` (کامپوننت جدید):** یک خط جدا زیر
  Pillهای انتخاب واحد فروش، بالای Stepper تعداد — رنگ Variant
  *انتخاب‌شده* (اگر ثبت شده باشد؛ اگر نه، هیچ‌چیز برای رنگ نشان
  داده نمی‌شود) با یک دایره هم‌رنگ + نام رنگ، بعدش هر ویژگی فنی
  *مختص همان Variant* با عنوان و مقدار با هم («عرض: ۲ متر»)، همه با
  «-» جدا از هم. تابع خالص جدید در `product-purchase-math.ts`:
  `getVariantDetailSegments` (رنگ همیشه اول، بعد ویژگی‌ها به ترتیب
  ثبت‌شده؛ ویژگی بدون نام یا بدون مقدار نادیده گرفته می‌شود).
- **بازطراحی بصری کارت قیمت** (کارفرما: «جالب و حرفه‌ای نیست»):
  قیمت نهایی بزرگ‌تر (`text-2xl`) با Badge تخفیف بلافاصله بعدش (نه
  قبلش — در RTL یعنی Badge حالا سمت چپ قیمت دیده می‌شود، ترتیب
  خواندن طبیعی‌تر)؛ قیمت خط‌خورده + مبلغ صرفه‌جویی به یک ردیف با
  هم، مبلغ صرفه‌جویی حالا یک Pill رنگی (`--sf-cherry-soft`/
  `--sf-cherry`) به‌جای متن ساده؛ یک خط جداکننده (`border-t`) قبل
  از ردیف موجودی، برای سلسله‌مراتب بصری واضح‌تر.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۴۵ تست کل پروژه — جایگزینی
  ۴ تست `getVariantDisplayLabel` با ۷ تست `getVariantDetailSegments`)،
  Build ✅.

**اصلاح دوم بخش قیمت طبق بازخورد کارفرما (بلافاصله بعد از اصلاح بالا):**

- بک‌گراند/سایه/گوشه‌گرد کارت قیمت کامل حذف شد — دیگر یک کارت
  نیست، فقط یک بلوک بدون بک‌گراند؛ همه محتوایش (قیمت، Badge تخفیف،
  قیمت خط‌خورده، Pill صرفه‌جویی) وسط‌چین شد (`items-center
  justify-center text-center`).
- ردیف وضعیت موجودی («نقطه سبز + موجود در انبار» / «ناموجود») کامل
  از نمایش حذف شد. منطق خودِ `isOutOfStock` دست‌نخورده ماند —
  همچنان Stepper تعداد را در ناموجود بودن پنهان می‌کند و دکمه
  افزودن به سبد را در `ProductAddToCartBar` غیرفعال/«ناموجود»
  می‌کند؛ فقط آن سطر *نمایشی* از کارت قیمت حذف شد.
- `ProductVariantDetails`: ترتیب بخش رنگ عوض شد — قبلاً «(دایره)
  رنگ: نام» بود؛ حالا «رنگ: (دایره) نام» — یعنی دایره رنگی *بعد*
  از دو‌نقطه «:» می‌آید، نه قبل از کلمه «رنگ». دور دایره یک رینگ
  سفید (`border-2 border-white`) + یک رینگ نازک تیره کم‌رنگ
  (`ring-1 ring-black/10`) اضافه شد تا رنگ‌های روشن هم روی
  بک‌گراند سفید/خاکستری روشن صفحه به‌وضوح دیده شوند.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (بدون تغییر در تست‌ها —
  فقط تغییر ظاهری/JSX، منطق پایه یکسان ماند، ۴۴۵ تست)، Build ✅.

**جدول ویژگی‌های فنی (طبق دستور دقیق کارفرما — اضافه‌شده به Product Details):**

- **`ProductTechnicalSpecsCard`** (کامپوننت جدید): از
  `Product.technicalSpecifications` (فیلدهای `key`/`value`) —
  فقط اگر محصول حداقل یک ردیف داشته باشد رندر می‌شود.
- پیاده‌سازی بصری با CSS Grid دو‌ستونه (`grid-cols-[1fr_2fr]` — عنوان
  ⅓، مقدار ⅔)، نه یک `<table>` HTML واقعی: چون هم گوشه‌گردشدن
  مستقل هر خانه، هم ۴px فاصله دقیق بین همه خانه‌ها (`gap-1`)، روی
  یک Table واقعی (به‌خاطر مدل Rendering خودِ Table/`border-spacing`)
  قابل‌اطمینان نبود؛ خروجی بصری همان جدولی است که کارفرما خواسته.
- **اصلاح‌شده طبق بازخورد کارفرما (برعکسِ نسخه اول):** اول ناحیه
  Grid خاکستری بود و خانه‌ها سفید؛ حالا برعکس — ناحیه Grid سفید
  می‌ماند (هم‌رنگ خودِ کارت) و خانه‌ها بک‌گراند خاکستری روشن
  (`bg-gray-100`) دارند؛ فاصله ۴px بینشان حالا سفیدِ زمینه کارت را
  نشان می‌دهد.
- خانه‌ها گوشه‌گرد. ستون عنوان وسط‌چین (`text-center`)، ستون مقدار
  راست‌چین (`text-right` — همان جهت تحت‌اللفظی «راست‌چین»
  درخواست‌شده، نه `text-start` منطقی).
- «هدر سراسری» بخش (نه هدر هر ستون) — آیکن `ListChecks` در دایره
  رنگی + عنوان Bold «ویژگی‌های فنی»، هم‌الگو دقیق با هدر
  `ProductDescriptionCard`؛ کل کارت هم بک‌گراند سفید + گوشه‌گرد است.
- `get-product-detail.ts` گسترش یافت: `technicalSpecifications`
  اضافه شد به `PRODUCT_DETAIL_FIELDS` + خروجی. هنوز عمداً اضافه
  نشده: `Product.technicalDescription` (متن آزاد فنی، جدا از همین
  جدول) — کارفرما فقط دستور جدول را داد، منتظر دستور بعدی برای آن.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۴۵ تست، بدون تغییر — این
  کامپوننت صرفاً نمایشی است، بدون منطق خالص جدید برای تست)، Build ✅.

**تکمیل Product Details طبق دستور دقیق بعدی کارفرما (دسته‌بندی/برند لینک‌شده، محصولات مرتبط، رفع باگ Variant، ملاحظات فنی):**

- **`ProductInfoHeader` گسترش یافت:**
  - Chip دسته‌بندی حالا `<Link href="/categories/{slug}">` است، نه
    فقط متن. اگر دسته‌بندی محصول یک والد هم داشته باشد (این پروژه
    حداکثر دو سطح دسته‌بندی دارد — `Category.parentId`)، هر دو Chip
    کنار هم نمایش داده می‌شوند؛ `getProductDetailBySlug` حالا
    `categories: {name,slug}[]` برمی‌گرداند (عنصر ۰ = والد اگر
    باشد، آخرین = خودِ دسته‌بندی)، نه یک `categoryName` تکی.
  - **نکته مهم:** صفحه مقصد `/categories/{slug}` هنوز در Storefront
    ساخته نشده — این یک حفرهٔ *از قبل موجود* در پروژه بود
    (`category-shortcuts.tsx` صفحه اصلی هم از قبل به همین مسیر
    لینک می‌داد بدون این‌که آن صفحه وجود داشته باشد)، نه چیزی که
    همین‌جا ایجاد شده باشد. ساختن خودِ آن صفحه (فهرست محصولات یک
    دسته‌بندی) یک ماژول کاملاً جدا و هم‌اندازه صفحه محصول است؛
    منتظر دستور/تأیید جدا.
  - Chip برند جدید («برند: نام‌برند»، فقط اگر `Product.brand`
    مقدار داشته باشد) — `get-product-detail.ts` حالا `brand` را هم
    Populate می‌کند (`brandName` در خروجی).
- **باگ رفع‌شده — `ProductVariantSelector` با یک Variant کامل مخفی
  می‌شد:** طبق بازخورد کارفرما، آن Pill تنها جای نمایش واحد فروش
  (`unit`) است؛ حذف کامل بخش یعنی آن اطلاعات هیچ‌جا دیده نمی‌شد.
  حالا با هر تعداد Variant (حتی ۱) رندر می‌شود.
- **عنوان جدول ویژگی‌ها عوض شد:** «ویژگی‌های فنی» ← «ویژگی‌های
  محصول» (فقط متن روی صفحه، خودِ Component/فایل همان
  `ProductTechnicalSpecsCard` ماند).
- **دو ردیف محصول مرتبط جدید، بعد از جدول ویژگی‌های محصول:**
  - **`RelatedProductsCarousel`** (کامپوننت عمومی جدید، هم‌ساختار
    دقیق با ردیف‌های صفحه اصلی — همان `SectionHeader` + همان اسکرول
    افقی `ProductCard` — اما بدون `seeAllHref`، پس دکمه «مشاهده
    بیشتر» ندارد؛ یک کامپوننت مشترک برای هر دو ردیف زیر، نه دو
    کپی تقریباً یکسان).
  - **«محصولات مشابه»** (`getSimilarProductCards` در
    `get-related-products.ts` جدید): رتبه‌بندی بر اساس شباهت
    *عنوان* — یک Text Index مونگو تازه روی `Product.title`
    (`ProductSchema.index({title:"text"})`) + `$meta:"textScore"`.
    حداکثر ۱۰ محصول.
  - **«همراه با این محصول خریده شده است»**
    (`getFrequentlyBoughtTogetherCards`): بر اساس Orderهای واقعی —
    هم‌الگو دقیق با `getBestSellerProductCards` در
    `homepage-products.ts` (Aggregate روی `Order`، سفارش‌های
    لغوشده/مرجوعی حذف)؛ این‌جا محصولاتی که در همان سفارش‌های این
    محصول هم بوده‌اند، بر اساس تعداد هم‌سفارشی مرتب می‌شوند.
    حداکثر ۱۰ محصول.
  - چند تابع/نوع private در `homepage-products.ts` برای استفاده
    مجدد Export شدند (نه Duplicate): `PRODUCT_CARD_FIELDS`،
    `LeanProductForCard`، `buildColorsMap`، `isDisplayable`،
    `toDisplayableCards`.
- **`ProductTechnicalNotes`** (کامپوننت جدید): فقط اگر
  `Product.technicalDescription` (متن آزاد، جدا از `description` و
  از جدول ویژگی‌ها — دستور صریح قبلی کارفرما همین یکی را برای بعداً
  نگه داشته بود) مقدار داشته باشد — یک خط ساده *بدون بک‌گراند*، در
  انتهای صفحه (بعد از دو ردیف محصول مرتبط بالا): «ملاحظات فنی: …».
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۴۵ تست — بدون تغییر؛
  Queryهای جدید DB-touching هستند، طبق قانون پروژه تست خالص
  ندارند)، Build ✅.

**باگ Production رفع‌شده — خطای سرور واقعی روی صفحه محصول بعد از همین Deploy بالا:**

کارفرما اسکرین‌شات خطای واقعی «This page couldn't load / A server
error occurred» را درست روی صفحه جزئیات محصول فرستاد.

- **علت:** `ProductSchema.index({title:"text"})` تازه اضافه‌شده بود.
  Mongoose ایندکس‌های جدید را در پس‌زمینه می‌سازد (`autoIndex`
  پیش‌فرض `true`)، نه فوری/همزمان با شروع فرآیند. اولین
  درخواست‌هایی که درست همان لحظه اول بعد از Deploy (قبل از
  تمام‌شدن ساخت Index) به `getSimilarProductCards` می‌رسیدند، با
  خطای مونگو «text index required for `$text` query» رد می‌شدند —
  یک Race Condition کلاسیک روی هر Deploy تازه (و روی هر Cold Start
  تازه سرورلس، چون Cache اتصال Mongoose هم‌فرآیندی است، نه
  سراسری).
- **رفع مستقیم:** `await Product.init()` در ابتدای
  `getSimilarProductCards` — طبق مستندات خودِ Mongoose، این Promise
  دقیقاً وقتی Resolve می‌شود که ساخت Index (اگر در حال انجام باشد)
  تمام شده باشد؛ صدازدن چندبارهٔ آن (هر درخواست) بی‌خطر و
  تقریباً بی‌هزینه است.
- **رفع سیستمی/مهم‌تر (Resilience):** در `page.tsx`، هر دو Query
  ردیف محصول مرتبط حالا با `Promise.allSettled` اجرا می‌شوند، نه
  `Promise.all` — یک خطای گذرا در هرکدام (این یکی یا هر خطای
  آینده‌ای مثل این) دیگر نمی‌تواند کل صفحه محصول (گالری/قیمت/افزودن
  به سبد) را از کار بیندازد؛ فقط همان ردیف خالی می‌ماند و خطا
  `console.error` می‌شود، نه Throw. این دو ردیف تکمیلی‌اند، نه بخش
  حیاتی صفحه — اصلی که از این پس برای هر Query غیرحیاتی مشابه در
  این صفحه باید رعایت شود.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۴۵ تست، بدون تغییر)،
  Build ✅.

**Branch فعلی:** `main`
**Feature بعدی:** منتظر تأیید کاربر روی بازطراحی گالری تصویر —
Approve → ماژول بعدی Product Details؛ یا Changes Required؛ یا
Rejected.

**سایت به PWA تبدیل شد (طبق درخواست صریح کارفرما، خارج از ترتیب
Phaseهای Homepage):**

- `src/app/manifest.ts` — فایل ویژه Next.js App Router؛ به‌صورت
  خودکار در `/manifest.webmanifest` سرو و لینکش در `<head>` تزریق
  می‌شود (نیازی به تگ دستی نیست). `scope`/`start_url` روی `/` (کل
  سایت)، `display: standalone`، `theme_color: #4f46e5`.
- آیکون‌ها (`public/icons/`): از همان طرح Badge دایره‌ای Indigo
  «فس» که در `MobileTopBar` استفاده می‌شود ساخته شدند (چون Logo
  واقعی هنوز آپلود نشده — نگاه کنید بخش ۲، ماژول Mobile Top Bar).
  سه سایز: `icon-192.png`، `icon-512.png` (`purpose: any`)،
  `icon-512-maskable.png` (`purpose: maskable`، بدون Padding اضافه
  چون خودِ Badge از قبل مرکزی و ساده است) + `apple-touch-icon.png`
  (۱۸۰px، برای iOS).
- `public/sw.js` — Service Worker حداقلی، **عمداً Network-Only برای
  صفحات/API** (فقط برای «قابلیت نصب» است، نه Offline کامل — Cache
  کردن پاسخ API می‌توانست باعث نمایش قیمت/موجودی قدیمی شود، برخلاف
  اصل «هرگز به داده Client/Cache به‌جای Backend واقعی اعتماد نکن»).
  فقط Assetهای Hash-based زیر `/_next/static/`، `/icons/`، `/fonts/`
  با Cache-First سرو می‌شوند چون هیچ‌وقت Stale نمی‌شوند. اگر در
  آینده Offline Fallback واقعی خواسته شد، باید آگاهانه و با تأیید
  اضافه شود، نه به این SW.
- `src/components/pwa/register-service-worker.tsx` — Client
  Component بی‌صدا (`return null`) در `layout.tsx` ریشه، ثبت SW را
  در `useEffect` انجام می‌دهد؛ سراسری است (هم Storefront هم
  Dashboard) چون Scope Manifest کل سایت را پوشش می‌دهد.
- `src/components/storefront/install-prompt.tsx` — بنر پیشنهاد نصب،
  فقط داخل `StorefrontChrome` رندر می‌شود (مشتری هدف نصب است، نه
  ادمین) و مثل `MobileBottomBar` در صفحه محصول پنهان می‌شود تا با
  `ProductAddToCartBar` تداخل نکند. منتظر رویداد بومی مرورگر
  `beforeinstallprompt` می‌ماند (Safari/iOS این رویداد را پشتیبانی
  نمی‌کند — محدودیت شناخته‌شده مرورگر، نه باگ). **منطق ۳۰ روز (طبق
  درخواست صریح):** اگر کاربر روی «بستن» بنر یا «رد» دیالوگ بومی
  کلیک کند، Timestamp در `localStorage` (`sf-pwa-install-dismissed-at`)
  ذخیره می‌شود و بنر تا ۳۰ روز دیگر نمایش داده نمی‌شود. اگر واقعاً
  نصب شود (رویداد `appinstalled` یا تشخیص `display-mode: standalone`
  در بارگذاری بعدی)، کلید `sf-pwa-installed` ثبت و بنر برای همیشه
  پنهان می‌شود.
- `src/app/layout.tsx`: افزوده‌شدن `viewport.themeColor` (سراسری،
  توسط `(storefront)/layout.tsx` به ارث می‌رسد مگر جایی Override
  شود) و `metadata.appleWebApp`/`metadata.icons`.
- `next.config.ts`: هدر `Cache-Control: no-cache` روی `/sw.js` تا
  آپدیت نسخه SW توسط CDN/مرورگر به تأخیر نیفتد.
- بدون Dependency جدید (بدون `next-pwa`/`serwist`) — چون Next.js
  16.3.1 از Turbopack استفاده می‌کند و پلاگین‌های Webpack-محور برای
  ساخت SW با آن سازگاری تضمین‌شده ندارند؛ به‌جایش یک SW دستی و
  حداقلی نوشته شد که کاملاً با معماری فعلی سازگار است.
- بدون Environment Variable جدید.
- تست‌ها: TypeScript ✅، ESLint ✅ (یک Warning جزئی در `sw.js` رفع
  شد)، Vitest (۴۴۵ تست، بدون تغییر — این ماژول منطق Pure Function
  جدیدی نداشت که نیاز به تست واحد داشته باشد؛ منطق ۳۰ روز صرفاً
  `Date.now()`/`localStorage` است)، Build ✅.
- **نیاز به تست واقعی روی Vercel (HTTPS اجباری برای PWA):** باز شدن
  منوی «نصب» در Chrome موبایل/دسکتاپ، ظاهرشدن آیکون صحیح بعد از
  نصب، رفتار «بستن» بنر (عدم نمایش تا ۳۰ روز — قابل شبیه‌سازی با
  دستکاری دستی `localStorage`)، عدم تداخل بنر با `ProductAddToCartBar`
  در صفحه محصول.

**اصلاح Layout کارت شگفت‌انگیز در صفحه «علاقه‌مندی‌ها»
(`FavoriteProductCard`)، به درخواست صریح کارفرما:**
- برچسب «پیشنهاد شگفت‌انگیز» + تایمر شمارش معکوس اکنون در یک ردیف
  واحد **بالای عنوان محصول** قرار دارند (قبلاً فقط متن ساده بدون
  تایمر، پایین عنوان بود). فضای خالی بین برچسب و تایمر با یک نوار
  Progress (همان منطق `elapsedPercent`) پر می‌شود — نه یک Gap خالی.
  از همان Hook مشترک `useOfferTimer` (اکسپورت‌شده از `product-card.tsx`)
  استفاده شد تا کد Duplicate نشود؛ ثابت `NO_OFFER_FALLBACK` هم برای
  همین منظور از آن فایل Export شد. وقتی Offer فعالی نیست، کل ردیف با
  `invisible` پنهان می‌شود اما فضا رزرو می‌ماند (هم‌الگو با
  `ProductCard`).
- نقطه‌های رنگ (`colors`) از ستون محتوا (کنار عنوان) به **زیر تصویر
  محصول، وسط‌چین** منتقل شدند (داخل همان `Link` تصویر، بعد از
  `div` تصویر).
- فایل تغییر‌یافته: `src/components/storefront/favorite-product-card.tsx`.
  فایل `src/components/storefront/product-card.tsx` فقط یک تغییر
  کوچک دارد: `NO_OFFER_FALLBACK` از `const` محلی به `export const`
  تبدیل شد (بدون تغییر رفتاری در خود `ProductCard`).
- بدون Model/API/Environment Variable جدید — صرفاً تغییر UI.
  تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۷۹ تست، بدون تغییر — این
  ماژول منطق Pure Function جدیدی نداشت)، Build ✅.

**صفحه جزئیات محصول — دو افزودهٔ مستقل، طبق دستور صریح بعدی
کارفرما:**

1. **برچسب «پیشنهاد شگفت‌انگیز» + تایمر بالای گالری تصاویر:**
   `getProductDetailBySlug` حالا `amazingOffer` را هم برمی‌گرداند
   (با همان `getActiveAmazingOffersByProductId` مشترک بقیه صفحات —
   بدون Query Duplicate). کامپوننت تازه
   `src/components/storefront/product-amazing-offer-banner.tsx` از
   همان Hook `useOfferTimer` (حالا Export‌شده از `product-card.tsx`)
   استفاده می‌کند و فقط وقتی `product.amazingOffer` مقدار داشته
   باشد در `page.tsx`، درست بالای `ProductImageGallery`، رندر
   می‌شود — برخلاف `ProductCard`، اینجا نیازی به `invisible`/رزرو
   فضا نیست چون صفحه تک‌محصولی است.
2. **بخش «از این محصول به سبد اضافه شد» (بین Stepper تعداد و کارت
   توضیحات):** کامپوننت تازه
   `src/components/storefront/product-cart-additions-summary.tsx`
   — یک ردیف به‌ازای هر Variant که کاربر از همین صفحه با موفقیت به
   سبد اضافه کرده (برچسب واحد × تعداد، با یک خط‌چین/Dot-Leader تا
   قیمت آن ردیف؛ همان الگو برای ردیف «جمع کل سفارش این محصول»)، به‌
   همراه دکمهٔ «رفتن به سبد خرید» (`/cart`). ظاهر طبق دستور دقیق:
   بدون بک‌گراند، فقط یک `border-dashed` دور کل بخش.
   - State آن (`additions: CartAddition[]`) داخل خودِ
     `ProductPurchasePanel` نگه داشته می‌شود — Fetch از سبد واقعی
     سرور نیست، فقط بعد از پاسخ *موفق* واقعی
     `POST /api/v1/cart/items` به‌روز می‌شود: `ProductAddToCartBar`
     یک Prop تازه `onAdded(variantId, quantity, finalUnitPrice)`
     گرفت که فقط در مسیر موفق صدا زده می‌شود؛ `ProductPurchasePanel`
     با تابع خالص تازه `mergeCartAddition` (در
     `product-purchase-math.ts`، تست واحد کامل) همان Variant را در
     صورت افزودن دوباره جمع می‌زند (تعداد جمع، قیمت واحد به‌روز)
     به‌جای ساختن ردیف تکراری. `computeCartAdditionsTotal` هم برای
     جمع کل. تا وقتی چیزی اضافه نشده، کل بخش رندر نمی‌شود.

بدون Model/API/Environment Variable جدید — هر دو صرفاً UI + یک
Query موجود (Amazing Offer) + State محلی صفحه. فایل‌های تغییریافته:
`get-product-detail.ts`، `product-add-to-cart-bar.tsx`،
`product-purchase-panel.tsx`، `product-purchase-math.ts`،
`(storefront)/products/[slug]/page.tsx`، و دو فایل تازه بالا
(`product-amazing-offer-banner.tsx`،
`product-cart-additions-summary.tsx`؛ `useOfferTimer` از قبل
Export بود، `product-card.tsx` تغییر نکرد). تست‌ها:
TypeScript ✅، ESLint ✅، Vitest (۴۸۶ تست — ۷ تست تازه برای
`mergeCartAddition`/`computeCartAdditionsTotal`) ✅، Build ✅.

**اصلاحات دقیق بعدی کارفرما روی همان دو بخش صفحه محصول:**

1. **`ProductAmazingOfferBanner`:** رنگ Badge برعکس شد (زمینه
   یک‌دست قرمز `--sf-cherry` + متن/آیکون سفید، به‌جای زمینه
   صورتی‌کم‌رنگ قبلی)؛ نوار Progress کامل حذف شد — فاصله بین
   Badge و تایمر حالا با `justify-between` است، نه یک نوار میانی.
2. **`ProductCartAdditionsSummary` (بازطراحی کامل):**
   - ظاهر یک‌دست با بقیه کارت‌های صفحه شد: زمینه سفید +
     `shadow-sm`، بدون `border-dashed`.
   - ردیف «جمع کل سفارش این محصول» + خط بالای آن حذف شدند؛ جمع کل
     حالا داخل خودِ دکمه پایین است.
   - دکمه پایین («پرداخت») رنگش عوض شد (`--sf-ink` سرمه‌ای تیره،
     نه آبی `--sf-accent` دکمه «افزودن به سبد خرید») و به دو ناحیه
     با خط جداکننده عمودی تقسیم شد: جمع کل (راست) | «پرداخت» +
     `ChevronLeft` (چپ).
   - کنار هر ردیف Variant یک دکمه گرد Minus («−») اضافه شد که واقعاً
     همان Item را از سبد سرور حذف می‌کند
     (`DELETE /api/v1/cart/items/:itemId`) — `CartAddition` یک
     فیلد تازه `itemId` گرفت (شناسه واقعی از پاسخ خودِ
     `POST /api/v1/cart/items`، نه ساختگی؛ `ProductAddToCartBar`
     آن را از `body.data.items[]` با تطبیق `variantId` استخراج
     می‌کند و به Prop تازه `onAdded(..., itemId)` می‌دهد).
   - **انیمیشن ورود:** این بخش دیگر یک‌باره ظاهر نمی‌شود — با
     تکنیک CSS `grid-template-rows: 0fr → 1fr` (بدون کتابخانه
     جدید، هم‌الگو با تکنیک Mount/Visible بعدی در Bottom Sheet
     `StorefrontSheet`) رشد می‌کند و کارت توضیحات را با
     همان Transition به پایین هل می‌دهد.

فایل‌های تغییریافته: `product-amazing-offer-banner.tsx`،
`product-cart-additions-summary.tsx` (بازنویسی)،
`product-add-to-cart-bar.tsx`، `product-purchase-panel.tsx`،
`product-purchase-math.ts`/`.test.ts` (فیلد `itemId`). بدون
Model/API جدید — از همان `DELETE /api/v1/cart/items/:itemId`
موجود استفاده شد. تست‌ها: TypeScript ✅، ESLint ✅ (یک خطای
`react-hooks/set-state-in-effect` در مسیر Reset انیمیشن با
جابه‌جایی `setState` به داخل تابع Cleanup رفع شد)، Vitest (۴۸۶
تست) ✅، Build ✅.

**اصلاحات دقیق سوم روی همان بخش‌های صفحه محصول:**

1. **`ProductAmazingOfferBanner` (نسخه دوم):** دیگر یک Badge/Pill
   مجزا برای برچسب نیست — برچسب و تایمر هر دو داخل یک کارت واحد
   جمع شدند: زمینه قرمز کم‌رنگ + مرز قرمز پررنگ (`border-2`)، با
   Padding؛ برچسب راست، تایمر چپ. فونت تایمر کمی بزرگ‌تر
   (`text-base`) و وزن ۳۰۰ (`font-light`) شد.
2. **پایداری «از این محصول به سبد اضافه شد» بعد از Refresh (بخش
   مهم این نوبت):** این بخش قبلاً فقط یک State محلی خالی
   (`useState<CartAddition[]>([])`) بود که با هر Reload صفحه صفر
   می‌شد. حالا تابع تازه
   `src/lib/storefront/get-product-cart-additions.ts`
   (`getCartAdditionsForProduct(userId, productId)`) مستقیماً از
   روی سند `Cart` واقعی کاربر (فقط `Cart.findOne` + فیلتر
   `item.product === productId`؛ عمداً `recalculateCart`/`save`
   صدا نمی‌زند — فقط یک Read سبک برای نمایش اولیه است) ردیف‌های
   همین محصول را می‌خواند؛ `page.tsx` (Server Component) این را
   صدا می‌زند و به `ProductPurchasePanel` به‌عنوان Prop تازه
   `initialCartAdditions` می‌دهد که حالا مقدار اولیه `useState`
   است (به‌جای آرایه خالی ثابت). یعنی از همان اولین Render صفحه
   (نه فقط بعد از یک Add تازه در همان بازدید) هر چیزی که واقعاً در
   سبد سرور هست دیده می‌شود؛ کاربر Guest همیشه فهرست خالی می‌گیرد
   (بدون Query).
3. **رنگ دکمه «پرداخت» برگشت به آبی، اما Outline:** به‌جای دکمه
   توپر سرمه‌ای نسخه قبل، حالا `border-2 border-[var(--sf-accent)]`
   + زمینه آبی شفاف (`bg-[var(--sf-accent-soft)]/70`) + متن/مرز
   تمام‌رنگ — نه یک دکمه توپر سفیدمتن مثل «افزودن به سبد خرید».

فایل‌های تغییریافته: `product-amazing-offer-banner.tsx`
(بازنویسی)، `product-cart-additions-summary.tsx` (فقط استایل
دکمه)، `product-purchase-panel.tsx` (Prop تازه
`initialCartAdditions`)، `(storefront)/products/[slug]/page.tsx`،
و فایل تازه `get-product-cart-additions.ts`. بدون Model/API جدید —
فقط یک Read تازه روی مدل `Cart` موجود. تست‌ها: TypeScript ✅،
ESLint ✅، Vitest (۴۸۶ تست، بدون تغییر — این بخش‌ها منطق Pure
Function جدیدی نداشتند) ✅، Build ✅.

**Hero Slider — ترنزیشن «ورق‌خوردن» به‌جای اسلاید افقی + بازگشت
نقطه‌ها به داخل تصویر:** طبق رفرنس اسکرین‌شات اپ Blu (تأکید صریح:
اسلایدر کاملاً تصویر واقعی از دیتابیس است، نه گرادیان کدنویسی‌شده —
یک تلاش اول اشتباه در این جهت انجام و قبل از Commit اصلاح شد).

`hero-slider.tsx` بازنویسی شد:

- مکانیزم قبلی (`flex` + `translateX` روی یک ردیف افقی، با
  `dir="ltr"` اجباری برای درست ماندن محاسبه در RTL) کنار گذاشته شد.
- حالا هر اسلاید `absolute inset-0` است و نقشش (`فعال`/`بعدی در
  صف`/`در حال خروج`/`مخفی`) نسبت به `index` فعلی با یک فرمول Modulo
  محاسبه می‌شود؛ چون دیگر بر پایه ترتیب Flex نیست، نیازی به Override
  جهت هم نمانده.
- اسلاید «در حال خروج» با کمی `rotate` + `translateY` منفی + محو
  شدن Opacity کنار می‌رود (افکت ورق‌خوردن)؛ جهت چرخش از یک State
  تازه (`direction: 1 | -1`) می‌آید که در Autoplay/Swipe/کلیک روی
  نقطه به‌درستی تنظیم می‌شود. اسلاید «بعدی در صف» کمی پایین‌تر،
  کوچک‌تر (`scale`) و Blur پشت اسلاید فعال منتظر است و هنگام تعویض
  به حالت واضح/`scale(1)` می‌رسد.
- **Dot Indicator برگشت به Overlay داخل خود تصویر** (پایین و
  وسط‌چین، `z-index` بالاتر از همه لایه‌های اسلاید) — این تصمیم قبلی
  (بیرون از قاب تصویر) به‌صراحت توسط کارفرما Revert شد.
- `AUTOPLAY_INTERVAL_MS` از ۴۵۰۰ به ۵۰۰۰ تغییر کرد.
- محتوای هر اسلاید (عکس تمام‌قد `object-cover` + Overlay تیره +
  عنوان/توضیح/دکمه پایین-چپ) دست‌نخورده ماند — فقط نحوه تعویض و
  محل نقطه‌ها تغییر کرد؛ **بدون تغییر در مدل `Banner`، Validation،
  یا API بنرها** (ابعاد/نسبت اسلایدر هم طبق تأکید صریح دست‌نخورده
  ماند: `aspect-[16/9]`/`sm:aspect-[21/9]`).

فایل تغییریافته: `src/components/storefront/hero-slider.tsx` (فقط
همین یک فایل). تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۸۶ تست،
بدون تغییر — این بخش منطق Pure Function جدیدی نداشت) ✅، Build ✅.

**Hero Slider — اصلاحات دقیق روی ترنزیشن ورق‌خوردن (طبق بازخورد
دوم):**

1. **حرکت افقی (X) اضافه شد:** اسلاید در حال خروج علاوه بر چرخش،
   حالا در جهت حرکت (`direction`) روی محور X هم جابه‌جا می‌شود
   (`translateX`)، نه فقط می‌چرخد.
2. **جابه‌جایی جزئی رو به پایین (Y):** اسلاید در حال خروج یک
   `translateY` مثبت (رو به پایین) هم گرفت.
3. **محو شدن سریع‌تر از حرکت:** `opacity` حالا Transition جداگانه و
   کوتاه‌تری از `transform` دارد (۳۲۰ در برابر ۶۰۰ میلی‌ثانیه) — یعنی
   اسلاید در حال خروج خیلی زودتر از تمام‌شدن کل مسیر حرکتش، کاملاً
   محو/نامرئی می‌شود («وقتی ۱۰۰ پیکسل حرکت کرد باید محو بشه»).
4. **ریست تایمر Autoplay روی تغییر دستی:** `useEffect` تایمر حالا به
   `index` هم وابسته است، نه فقط `banners.length` — با هر Swipe یا
   کلیک روی نقطه، شمارش ۵۰۰۰ میلی‌ثانیه‌ای دوباره از صفر شروع
   می‌شود (قبلاً یک Swipe درست قبل از تیک بعدی Autoplay می‌توانست
   باعث یک تعویض زودهنگام و ناخواسته شود).
5. اسلاید «بعدی در صف» کمی فاصله/تفاوت اندازه بیشتری گرفت
   (`translateY(8%) scale(0.9) blur(8px)` به‌جای مقادیر قبلی) تا هم
   تفاوت پایین‌تر/کوچک‌تر بودنش واضح‌تر دیده شود، هم رسیدنش به
   بزرگ‌تر/بالاتر (اسلاید فعال) محسوس‌تر باشد.

فایل تغییریافته: همان `hero-slider.tsx` (بدون تغییر در فایل دیگر).
تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۸۶ تست) ✅، Build ✅.

**Hero Slider — اصلاح ۴ باگ گزارش‌شده روی ترنزیشن ورق‌خوردن:**

1. **فضای خالی کنار صفحه رفع شد:** والد اسلایدها دوباره
   `overflow-hidden` گرفت (در تلاش قبلی برای اجازه دادن به چرخش/
   حرکت اسلاید خروجی برداشته شده بود) — بدون این، `translateX` روی
   یک عنصر `position: absolute` باعث افزایش عرض واقعی صفحه و ایجاد
   یک نوار خالی/Scroll افقی ناخواسته می‌شد.
2. **جهت خروج Swipe برعکس بود، درست شد:** طبق بازخورد، وقتی انگشت
   از راست به چپ کشیده می‌شود (`direction === 1`، رفتن به جلو)،
   اسلاید در حال خروج باید از **سمت چپ** خارج شود، نه راست — علامت
   `translateX` اسلاید خروجی معکوس شد (`-dirSign * 120` به‌جای
   `dirSign * 110`).
3. **جهت چرخش نسبت به سمت خروج:** با اصلاح بند ۲، رابطه چرخش-جهت
   خودش هم درست شد (فرمول `rotate` تغییری نکرد، چون رابطه‌اش با سمت
   خروج معکوس بود؛ فقط بعد از فیکس بند ۲ هم‌راستا شد): خروج از چپ →
   پادساعت‌گرد (`rotate` منفی)، خروج از راست → ساعت‌گرد (`rotate`
   مثبت).
4. **محو شدن خیلی زودهنگام بود:** به `opacity` در `SLIDE_TRANSITION`
   یک `transition-delay` (۱۸۰ میلی‌ثانیه) اضافه شد — یعنی اسلاید در
   حال خروج ابتدا واقعاً چند پیکسل حرکت/چرخش می‌کند و تازه بعد از آن
   شروع به محو شدن می‌کند، نه از لحظه صفر.
5. **نقطه‌ها برگشتند بیرون از اسلایدر:** طبق بازخورد صریح («اینطوری
   که الان می‌بینم خوشگل نیست»)، Dot Indicator دوباره یک ردیف مجزا
   پایین و خارج از قاب تصاویر شد (نه Overlay داخل تصویر — تصمیم قبلی
   Revert شد).

فایل تغییریافته: همان `hero-slider.tsx`. تست‌ها: TypeScript ✅،
ESLint ✅، Vitest (۴۸۶ تست) ✅، Build ✅.

**صفحات Storefront «درباره ما» (`/about`) و «سوالات متداول»
(`/faq`) طراحی و پیاده‌سازی شدند:**

Backend/Dashboard این دو (مدل `AboutUs`، مدل `Faq`، `GET /api/v1/
about-us`، `GET /api/v1/faqs`، فرم‌های Dashboard) از قبل کامل بودند؛
فقط خود صفحات Storefront ساخته نشده بودند — Footer و `AboutUsCard`
صفحه اصلی از قبل به `/about`/`/faq` لینک می‌دادند (مسیرهای ۴۰۴ تا
الان).

- **`/about`:** Server Component که مستقیم `getAboutUs()` را
  می‌خواند (بدون Round-trip به API خودمان — هم‌الگو با بقیه
  بخش‌های صفحه اصلی)، پشت یک تابع `getAboutUsSafe()` با
  `try/catch` (اگر DB در دسترس نبود، صفحه خراب نمی‌شود). عکس Cover
  (اگر `imageUrl` ثبت شده باشد) + عنوان + متن کامل با
  `whitespace-pre-line` (برخلاف `AboutUsCard` که فقط سه خط خلاصه
  نشان می‌دهد). اگر `content` هنوز خالی باشد (مقدار پیش‌فرض مدل)،
  Empty State صادقانه («هنوز محتوایی ثبت نشده»).
- **`/faq`:** Server Component که مستقیم مدل `Faq` را با فیلتر
  `isActive: true` می‌خواند (پشت `getActiveFaqsSafe()`، همان الگوی
  try/catch). آکاردئون سوالات (`FaqAccordion`، کامپوننت جدید) عمداً
  با `<details>`/`<summary>` بومی HTML ساخته شده — بدون
  `useState`/Client Component، طبق اصل «از JavaScript اضافی در
  Client جلوگیری کن»؛ چرخش فلش با `group-open:rotate-180` Tailwind.
  لیست خالی → همان Empty State مشترک.
- هر دو صفحه از `PageHeader` مشترک (بازگشت + عنوان) استفاده می‌کنند
  — همان کامپوننتی که صفحات «حساب من»/«علاقه‌مندی‌ها» دارند؛
  کامپوننت جدیدی برای Header ساخته نشد.
- هر دو `export const revalidate = 60` دارند (وگرنه Next.js آن‌ها
  را کاملاً Static می‌ساخت و تغییرات Dashboard تا Deploy بعدی دیده
  نمی‌شد — همان درسی که قبلاً برای صفحه اصلی گرفته شده بود).

فایل‌های جدید: `src/app/(storefront)/about/page.tsx`,
`src/app/(storefront)/faq/page.tsx`,
`src/components/storefront/faq-accordion.tsx`. هیچ فایل دیگری
(Model/API/Dashboard/Footer) تغییر نکرد. تست‌ها: TypeScript ✅،
ESLint ✅، Vitest (۴۸۶ تست، بدون تغییر) ✅، Build ✅ (هر دو مسیر
به‌صورت `○` استاتیک/ISR در خروجی Build ظاهر شدند).

**صفحات Storefront «تماس با ما» (`/contact`) و «قوانین و مقررات»
(`/terms`) طراحی و پیاده‌سازی شدند:**

**تماس با ما:** Backend/Dashboard از قبل کامل بود (مدل `ContactUs`،
`GET/PATCH /api/v1/contact-us`، فرم Dashboard) — فقط خود صفحه
Storefront ساخته نشده بود.

- منطق ساخت فهرست «راه‌های ارتباط سریع» (تلفن اصلی + چت پشتیبانی +
  تلگرام/واتساپ/روبیکا/ایتا) که قبلاً فقط داخل `support-popup.tsx`
  (Dropdown آیکون هدست در Top Bar) بود، به یک فایل مشترک منتقل شد:
  `src/lib/storefront/support-contact-items.ts`
  (`buildSupportContactItems`). `support-popup.tsx` الان از همین
  فایل Import می‌کند — رفتار/ظاهرش عیناً same مانده (Type
  `SupportContactData` هم از همین فایل Re-export می‌شود تا
  `mobile-top-bar.tsx`/`page.tsx` نیازی به تغییر Import نداشته
  باشند).
- صفحه `/contact` همین فهرست مشترک را با ردیف‌های اضافی مدل
  `ContactUs` که در Popup نیست ترکیب می‌کند: تلفن دوم، ایمیل، آدرس،
  «مسیر یابی روی نقشه» (فقط اگر lat/lng ثبت شده باشد — یک لینک ساده
  به Google Maps، **نه** نقشه Embed شده با Neshan؛ تا معماری/محل
  مصرف کلید Neshan مشخص و تأیید نشده، همین راه‌حل بدون نیاز به کلید
  کافی است)، و ساعات کاری.

**قوانین و مقررات:** برخلاف سه بخش قبلی، این یکی از صفر ساخته شد —
قبل از این هیچ Model/API/فرم Dashboardی برایش وجود نداشت:

- `src/models/Terms.ts` — سند تکی (`title`/`content`)، عیناً هم‌الگو
  با `AboutUs` (بدون فیلد تصویر).
- `src/lib/validations/terms.ts` (+ تست) و
  `GET`/`PATCH /api/v1/terms` — عیناً هم‌الگو با `about-us`.
- `TermsForm` (Dashboard) + صفحه `/dashboard/settings/terms` + یک
  ردیف جدید در فهرست `/dashboard/settings`.
- صفحه Storefront `/terms` — عیناً هم‌شکل `/about` (بدون تصویر).

هر سه صفحه (`/contact`, `/terms`) از `PageHeader` مشترک استفاده
می‌کنند، پشت یک تابع Safe با `try/catch` هستند، و
`export const revalidate = 60` دارند — همان الگوی `/about`/`/faq`.
Footer از قبل به هر دو مسیر لینک می‌داد (۴۰۴ تا الان).

فایل‌های جدید: `src/models/Terms.ts`,
`src/lib/validations/terms.ts` (+ test),
`src/app/api/v1/terms/route.ts`,
`src/components/settings/terms-form.tsx`,
`src/app/(dashboard)/dashboard/settings/terms/page.tsx`,
`src/app/(storefront)/terms/page.tsx`,
`src/app/(storefront)/contact/page.tsx`,
`src/lib/storefront/support-contact-items.ts`. فایل تغییریافته:
`src/components/storefront/support-popup.tsx` (فقط Refactor، بدون
تغییر رفتار) و `src/app/(dashboard)/dashboard/settings/page.tsx`
(یک ردیف جدید). تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۸۹ تست —
۳ تست جدید برای `terms`) ✅، Build ✅ (هر سه مسیر Storefront جدید
به‌صورت `○` استاتیک/ISR ظاهر شدند).

**بازطراحی کامل صفحه «تماس با ما» (`/contact`) + لوگوی رسمی روبیکا:**
طبق بازخورد، فهرست زیرهم/جدولی کنار گذاشته شد. چیدمان جدید با
اولویت صریح کارفرما: **آدرس ← تلفن تماس ← تلفن تماس دوم ← ایمیل ←
شبکه‌های اجتماعی و پیام‌رسان‌ها**.

- Hero گرادیان navy (پالت Storefront) با شیشه‌ای/نقطه‌چین، و
  ساعات کاری به‌صورت Pill داخل آن؛ کارت‌ها با هم‌پوشانی روی Hero،
  ورود پله‌ای (`.sf-fade-up` جدید در `globals.css`، با احترام به
  `prefers-reduced-motion`).
- آدرس: کارت اول + دکمه تمام‌عرض «مسیریابی روی نقشه» (لینک ساده Google
  Maps، فقط اگر lat/lng ثبت شده).
- تلفن‌ها: دو کارت کنار هم (اگر یکی باشد تمام‌عرض)، شماره `dir="ltr"`
  با `tel:`. ایمیل: کارت تمام‌عرض با `mailto:`.
- شبکه‌ها: آیکون‌ها **کنار هم** (Flex-wrap وسط‌چین) روی کاشی‌های
  گرادیان رنگ برند؛ ترتیب: پشتیبانی، اینستاگرام، تلگرام، واتساپ،
  روبیکا، ایتا. داده از دو منبع ادغام می‌شود: `ContactUs` مقدم، و
  `SocialLinks` (فقط فعال‌ها) برای اینستاگرام و Fallback بقیه.
- `RubikaIcon` در `social-icons.tsx` با **لوگوی رسمی چندرنگ** (SVG
  ارسالی کارفرما) جایگزین شد — تنها آیکون بدون `currentColor`؛ چون
  Footer و Popup پشتیبانی هم همین را Import می‌کنند، آن‌جاها هم
  اکنون لوگوی رسمی چندرنگ دیده می‌شود. رنگ Tint روبیکا در
  `support-contact-items.ts` به بنفش لوگو (`#794387`) تغییر کرد.

فایل‌ها: `contact/page.tsx` (بازنویسی)، `social-icons.tsx`،
`support-contact-items.ts`، `globals.css` (فقط افزودن). تست‌ها:
TypeScript ✅، ESLint ✅، Vitest (۴۸۹) ✅، Build ✅. (بررسی بصری در
مرورگر در Sandbox ممکن نبود — نیاز به تأیید چشمی شما روی Deploy.)

**اصلاح آیکون‌های شبکه‌های اجتماعی (تماس با ما + Footer):**

- `RubikaIcon` دیگر چندرنگ نیست؛ از فایل رسمی، اما **تک‌رنگ با
  `currentColor`** مثل بقیه (وجه‌ها با `fillOpacity` از هم جدا
  می‌مانند، مکعب مرکزی کم‌رنگ). نتیجه: در Footer مشکی/Ink روی دایره
  خاکستری، در صفحه تماس سفید روی دایره رنگی. (تصمیم قبلی «لوگوی
  چندرنگ همه‌جا» با همین بازخورد Revert شد.)
- صفحه `/contact`: کارت سفید پشت آیکون‌ها حذف شد؛ آیکون‌ها کوچک‌تر
  (`size-11` با آیکون `size-5`) و **دایره‌ای** (`rounded-full`)؛
  کاشی روبیکا هم گرادیان بنفش گرفت (دیگر کاشی سفید نیست). در موبایل
  ۳ آیکون در هر ردیف (`max-w-[17rem]`)، از `sm` به بالا یک ردیف.

فایل‌ها: `social-icons.tsx`, `contact/page.tsx`. تست‌ها: TypeScript ✅،
ESLint ✅، Vitest (۴۸۹) ✅، Build ✅.
**اصلاحات صفحه جزئیات محصول (خلاصه سبد + تایمر):**
- تایمر `ProductAmazingOfferBanner`: وزن از `font-light` به `font-normal` (یک درجه ضخیم‌تر).
- عنوان خلاصه سبد: «از این محصول به سبد خرید اضافه شده است».
- دکمه کنار هر ردیف (`ProductCartAdditionsSummary`): اگر تعداد ۱ باشد آیکون سطل زباله و `DELETE`؛ اگر بیشتر باشد آیکون منفی و `PATCH` با `quantity - 1` (Prop تازه `onUpdated`).
- ردیف ناموجود از فهرست حذف نمی‌شود؛ به‌جای قیمت با رنگ قرمز «ناموجود شده است» نشان می‌دهد و در جمع دکمه پایین حساب نمی‌شود. `CartAddition.isAvailable` (اختیاری، پیش‌فرض `true`) اضافه شد.
- `getCartAdditionsForProduct`: حالا `recalculateCart` را (بدون `save`) اجرا می‌کند تا وضعیت موجودی تازه باشد؛ فقط وقتی سبد ردیفی از همین محصول دارد.
- تست‌ها: TypeScript ✅، ESLint ✅، Vitest (۴۹۰) ✅، Build ✅.


**اصلاحات UI/ناوبری Storefront (صفحه محصول، علاقه‌مندی‌ها، صفحه اصلی):**
- `getCategoryWithSubcategories` حالا Slug دسته سطح دوم را هم می‌پذیرد (قبلاً فقط `parentId: null` → Chip دسته سطح دوم در صفحه محصول خالی/۴۰۴ بود)؛ `parent` برای Breadcrumb برمی‌گردد.
- صفحه محصول: تایمر شگفت‌انگیز `font-bold`؛ آیکون هدر نظرات هم‌اندازه بقیه (`h-7 w-7 rounded-lg`/`h-4 w-4`)؛ بج درصد تخفیف قبل از قیمت در DOM (سمت راست در RTL) با `flex-wrap`؛ آیکون `ShoppingCart` در عنوان خلاصه سبد؛ رنگ Primary آبی (`--sf-accent*`) در کامپوننت‌های همین صفحه با `--color-primary*` جایگزین شد.
- علاقه‌مندی‌ها: ردیف برچسب شگفت‌انگیز فقط وقتی Offer هست رندر می‌شود (بدون `invisible`/فضای رزروشده).
- صفحه اصلی: «مشاهده بیشتر» جدیدترین‌ها → `/categories/all?sort=newest`؛ پرفروش‌ترین‌ها/شگفت‌انگیزها → `/categories/all` (فیلتر اختصاصی پرفروش/شگفت‌انگیز در لیست هنوز نیست)؛ آیکون جستجو → `/categories/all` (دارای ورودی جستجو).
- تست: Lint ✅ Typecheck ✅ Vitest (۸۱۶) ✅ Build ✅ (با Env ساختگی؛ بررسی بصری NOT VERIFIED).

- رنگ آبی `--sf-accent*` در سبد خرید (`cart-page-client.tsx`) و دسته‌بندی‌ها (`category-filter-bar.tsx`، `category-products-section.tsx`) و `empty-state.tsx` مشترک با رنگ اصلی سایت `--color-primary*` جایگزین شد (رنگ‌های خنثی/وضعیت دست‌نخورده). تست: Lint ✅ Typecheck ✅ Vitest (۸۱۶) ✅ Build ✅ (بررسی بصری NOT VERIFIED).

## 3. Completed Features

- ✅ Bootstrap پروژه (Next.js 16.3، TypeScript، Tailwind v4، فونت،
  Design Tokens، ساختار پوشه‌ای)
- ✅ Authentication واقعی: OTP با sms.ir (متد Pattern/Verify)، Session
  با jose، اولین کاربر = Super Admin (Atomic)، RBAC کامل
- ✅ Dashboard: Layout (Sidebar/Topbar/Drawer با انیمیشن)، صفحه
  Overview با KPI/نمودار/جدول (همه واقعی از `src/lib/dashboard/overview.ts`)
- ✅ Users Management: لیست با Pagination/جستجو/فیلتر واقعی، جزئیات
  کاربر، تغییر نقش و فعال/غیرفعال‌سازی با Authorization و محافظت‌های
  امنیتی کامل
- ✅ Categories Management: نمای درختی ۲ سطحی، CRUD کامل، Validation
  عمق در Server (نه فقط UI)
- ✅ Products Management: مدل کامل (Variant تعبیه‌شده با واحد/ویژگی/
  قیمت/تخفیف/موجودی، ویژگی‌های فنی Flexible، تصاویر)، آپلود واقعی
  تصویر به Cloudinary با Cropper نسبت ۳:۴، لیست با جستجو/فیلتر/
  Pagination، فرم کامل ساخت/ویرایش، Soft Delete
- ✅ Colors (زیرمجموعه Settings): مدل مستقل Color (نام + کد Hex)،
  مدیریت کامل در `/dashboard/settings/colors`، انتخاب رنگ در هر
  Variant محصول (حداکثر یک رنگ در هر Variant، با نمایش دایره رنگی
  واقعی نه فقط متن)
- ✅ `Combobox` سفارشی جایگزین `<select>` بومی HTML شد در کل پروژه
- ✅ ابزار `scripts/vercel-env-sync.sh` برای تنظیم یکجای Environment
  Variables (کاربر دستی استفاده کرد، فعلاً نیازی به اجرای مجدد نیست)
- ✅ رفع باگ: کلیک بیرون پاپ‌اپ خروج از حساب حالا آن را می‌بندد؛ مدت
  Session به ۹۰ روز افزایش یافت
- ✅ Orders Management: مدل کامل با Snapshot محصول/قیمت در زمان سفارش
  (تغییر بعدی قیمت محصول، سفارش‌های قبلی را دستکاری نمی‌کند)، State
  Machine وضعیت سفارش (Transitionهای مجاز اعتبارسنجی می‌شوند، نه هر
  تغییری)، ۳ حالت پرداخت (آنلاین/نقدی/ترکیبی با محاسبه خودکار
  پیش‌پرداخت سمت Server)، کسر/بازگردانی خودکار موجودی، ساخت سفارش
  دستی توسط کارمند/ادمین (چون Storefront/Checkout واقعی هنوز ساخته
  نشده) با جستجوی محصول زنده و Find-or-Create مشتری بر اساس شماره
  موبایل
- ✅ Discounts + Amazing Offers: مدل مستقل `AmazingOffer` (بدون Snapshot
  — همیشه از قیمت/عنوان زنده محصول می‌خواند، چون یک Overlay تبلیغاتی
  زنده است نه رکورد مالی مثل Order)، وضعیت (فعال/زمان‌بندی‌شده/منقضی/
  متوقف‌شده) کاملاً از Backend محاسبه می‌شود، جلوگیری از Offer همپوشان
  روی یک Variant، صفحه مدیریت با فیلتر وضعیت و Countdown سمت Client
  (فقط UX، منبع حقیقت Backend است)؛ صفحه `/dashboard/discounts` به‌عنوان
  نمای کلی خواندنی محصولات تخفیف‌دار (خودِ ویرایش تخفیف همچنان در فرم
  محصول انجام می‌شود تا دو منبع حقیقت برای یک داده ساخته نشود)
- ✅ Customers: نمای خواندنی مشتریان (role=customer) با جستجو،
  Pagination، تعداد سفارش و مجموع خرید (از Aggregation روی Order، نه
  فیلد ذخیره‌شده — همیشه به‌روز است)، صفحه جزئیات با تاریخچه سفارش‌های
  همان مشتری؛ تغییر نقش/فعال‌سازی حساب عمداً اینجا تکرار نشده و به
  صفحه Users که قبلاً همین قابلیت را دارد ارجاع داده می‌شود
- ✅ Payment: مدل مستقل `Payment` (طبق بند ۳۱ — جدا از `Order`، امکان
  چند تلاش پرداخت برای یک سفارش)، اتصال واقعی به زرین‌پال (API v4،
  `currency: "IRT"` چون کل پروژه با تومان کار می‌کند نه ریال)، آدرس
  Sandbox/Production کاملاً از `ZARINPAL_MODE` مشتق می‌شود (سوییچ بدون
  تغییر کد)، مسیر Callback عمومی (بدون نیاز به ورود — مرورگر مشتری،
  نه کارمند، به آن هدایت می‌شود) که مبلغ را همیشه از رکورد ذخیره‌شده
  Verify می‌کند نه از Query String قابل‌دستکاری، صفحه عمومی نتیجه
  پرداخت (`/payment/result`)، و پنل «پرداخت آنلاین» در صفحه جزئیات
  سفارش برای ساخت/کپی لینک پرداخت توسط کارمند (چون Checkout واقعی
  Storefront هنوز نیست). موفقیت پرداخت عمداً وضعیت سفارش را خودکار
  تغییر نمی‌دهد — State Machine سفارش یک تصمیم آگاهانه ادمین می‌ماند
- ✅ Coupon / Discount Code System + Automatic Payment Reward (Master
  Prompt جدید بندهای ۲۵-۴۵): `Coupon` Entity مستقل (نه فیلد داخل
  Product/Order)، عمومی/خصوصی، سقف تخفیف، حداقل مبلغ سفارش، بازه
  زمانی، محدودیت تعداد کل و محدودیت هر کاربر؛ `CouponRedemption` برای
  ردیابی مصرف هر کاربر و جلوگیری از Race Condition (رزرو اتمیک
  `usedCount` با `findOneAndUpdate` + شرط `$expr`)؛ `DiscountSettings`
  Singleton برای تخفیف خودکار پرداخت آنلاین/ترکیبی؛ موتور محاسبه
  متمرکز `src/lib/discounts/engine.ts` (بند ۴۲) که Coupon و Payment
  Reward را طبق بند ۴۱ **متقابلاً منحصر به فرد** می‌کند (تصمیم صریح
  کاربر — جزئیات در بخش ۱۳)؛ اعتبارسنجی Coupon به‌صورت تابع خالص جدا
  از DB (`validate-coupon.ts`) برای تست‌پذیری کامل بند ۴۵؛ فرم ساخت
  سفارش کد تخفیف را زنده Preview می‌کند ولی Backend همیشه دوباره و
  مستقل محاسبه می‌کند (بند ۴۴)؛ Dashboard: `/dashboard/coupons` (لیست
  + فرم با انتخاب کاربران خصوصی از طریق Search) و
  `/dashboard/settings/discounts` (تنظیم پاداش پرداخت)
- ✅ تقویم شمسی برای Coupon + Coupon Code Generator: تاریخ شروع/انقضای
  Coupon با کتابخانه `jalaali-js` به‌طور کامل Jalali نمایش و دریافت
  می‌شود (`JalaliDatePicker` — سه Combobox روز/ماه/سال، بدون هیچ
  المان native `<input type=date>` که همیشه Gregorian است)؛ تبدیل
  به/از ISO با لنگر UTC نیمه‌شب (بدون درگیری Timezone). Code Generator
  (`generateCandidateCouponCode`, تابع خالص) با ترکیب چند Theme
  فرش‌محور و الگوی تصادفی کد پیشنهاد می‌دهد، سپس از طریق
  `/api/v1/coupons/check-code` در‌دسترس بودن را تأیید می‌کند تا کد
  تکراری پیشنهاد نشود؛ در فرم ساخت Coupon هم به‌صورت خودکار در بدو باز
  شدن فرم اجرا می‌شود هم با دکمه «پیشنهاد کد تخفیف» تکرارپذیر است
- ✅ تقویم شمسی برای Amazing Offer: `JalaliDateTimePicker`
  (`src/components/ui/jalali-datetime-picker.tsx`) با ۵ Combobox
  (روز/ماه/سال/ساعت/دقیقه) جایگزین `<input type="datetime-local">`
  شد. برخلاف `JalaliDatePicker` مخصوص Coupon (که لنگر UTC نیمه‌شب
  دارد چون فقط «روز» مهم است)، این یکی زمان محلی مرورگر را می‌خواند
  و می‌نویسد — چون این فیلدها لحظه دقیق شروع/پایان Countdown واقعی
  را تعیین می‌کنند، نه فقط یک روز تقویمی؛ `isoToJalaliDateTime()` /
  `jalaliDateTimeToIso()` در `src/lib/utils/jalali.ts` این تفاوت را
  از توابع Date-Only مجزا نگه می‌دارند تا با هم اشتباه گرفته نشوند
- ✅ Social Links (Settings): مدل Singleton `SocialLinks` با آرایه
  `links` (`platform`/`url`/`isActive`) — پلتفرم‌ها در ثابت
  `SOCIAL_PLATFORMS` (`src/models/SocialLinks.ts`) تعریف شده‌اند تا
  افزودن شبکه اجتماعی جدید در آینده فقط یک خط باشد، بدون تغییر
  Model/Route/UI. `getSocialLinks()` سند را Atomic می‌سازد (الگوی
  `getDiscountSettings`) و اگر پلتفرم جدیدی بعداً به لیست اضافه شود،
  خودکار با مقدار پیش‌فرض به سندهای قدیمی اضافه می‌کند (بدون Migration
  دستی). `GET /api/v1/social-links` عمداً **بدون Auth** است (اولین
  Route عمومی پروژه) چون هم Dashboard هم Storefront آینده به آن نیاز
  دارند و داده حساس نیست؛ `PATCH` با `SETTINGS_MANAGE` محافظت می‌شود.
  UI: `/dashboard/settings/social-links`.
- ✅ Province/City (بند ۳ سند Audit): مدل‌های `Province`
  (`name`+`code` یکتا) و `City` (`name`+`code` یکتا+`province` Ref،
  Index روی `{province, name}`). Import از Excel با معماری دو-لایه‌ی
  عمداً جدا:
  - `validate-province-city-rows.ts` — تابع **خالص** (بدون DB/فایل)
    که ستون‌های `Province`/`Province Code`/`City`/`City Code` را
    Validate می‌کند، تشخیص Duplicate کد می‌دهد و شماره سطر واقعی Excel
    را گزارش می‌کند؛ کاملاً قابل Unit Test (۶ تست).
  - `parse-excel.ts` — فقط I/O (خواندن Buffer با کتابخانه `exceljs`؛ فقط `.xlsx`).
  - `import-provinces-cities.ts` — `bulkWrite` در Mongo؛ ابتدا با
    `runInTransaction` تلاش می‌کند (روی Atlas/Replica Set کار
    می‌کند)، و اگر Deployment از Transaction پشتیبانی نکند (مثلاً
    Mongo Standalone محلی)، به‌صورت Best-effort غیر-Transactional
    Fallback می‌کند و این را در پاسخ API (`transactional: false`)
    گزارش می‌دهد.
  - `POST /api/v1/provinces/import` (`LOCATIONS_MANAGE`, multipart
    file)، `GET /api/v1/provinces` و `GET /api/v1/cities?province=`
    هر دو **بدون Auth** (عمومی، مثل social-links) چون فرم‌های Address
    آینده در Storefront هم به آن‌ها نیاز دارند.
  - RBAC: پرمیشن‌های جدید `LOCATIONS_READ` (Staff+) و
    `LOCATIONS_MANAGE` (Admin+) اضافه شدند.
  - UI: `/dashboard/settings/provinces-cities` (آپلود Excel + فهرست
    استان‌ها).
  - ⚠️ TODO یادداشت‌شده: فرم آدرس فعلی `Order.shippingAddress`
    همچنان `province`/`city` را به‌صورت Free-text ذخیره می‌کند (تغییر
    ندادم چون خارج از Scope این Phase بود). قبل/حین Phase 5 (Address +
    Map) باید این فرم به Dropdown مبتنی بر این API‌ها مهاجرت کند.
- ✅ Neshan Map — تصمیم معماری (بند ۴ سند Audit): `NEXT_PUBLIC_NESHAN_API_KEY`
  انتخاب شد (نه `NESHAN_API_KEY`) چون ویجت نقشه در مرورگر اجرا می‌شود؛
  دلیل کامل در `src/config/env.ts`. اضافه شد به Schema اعتبارسنجی Env
  (اجباری) و `.env.example`. یک لایه پیکربندی مشترک در
  `src/lib/neshan/config.ts` ساخته شد که Phase 5 (Map Picker واقعی) از
  آن استفاده می‌کند. **کاربر باید مقدار واقعی Key را خودش در Vercel
  Environment Variables اضافه کند** — تا آن زمان Build/Deploy با خطای
  Env ناقص متوقف می‌شود (رفتار یکسان با بقیه Secret های پروژه).
- ✅ Address + Map Picker (بند ۵ سند Audit): به‌جای ساخت یک Model
  Address کاملاً مستقل (که چون هیچ Address Book مستقلی برای مشتری در
  Scope فعلی پروژه نبود، فقط پیچیدگی بدون فایده اضافه می‌کرد)، زیرساخت
  روی همان `Order.shippingAddress` موجود ساخته شد — که تنها محل واقعی
  دریافت آدرس در پروژه است:
  - دو فیلد اختیاری `latitude`/`longitude` به `IShippingAddress` (هم
    Model هم Validation Zod) اضافه شد — Additive و Backward-compatible،
    سفارش‌های قدیمی این دو فیلد را ندارند و مشکلی ایجاد نمی‌کند.
  - `ProvinceCitySelect` (`src/components/addresses/`) — کامپوننت
    مشترک دو Dropdown استان→شهر (شهر فقط بعد از انتخاب استان فعال
    می‌شود)، مصرف‌کننده APIهای Phase 3. جایگزین دو `Input` آزاد قبلی
    در فرم سفارش شد؛ اکنون هیچ Input متنی برای استان/شهر باقی نمانده
    (رفع دقیق TODO یادداشت‌شده در Phase 3).
  - `NeshanMapPicker` (`src/components/maps/`) — نقشه Leaflet نشان
    (پکیج رسمی `@neshan-maps-platform/leaflet`) با Marker
    قابل‌جابه‌جایی/کلیک‌پذیر؛ روی «تأیید موقعیت» با
    `GET https://api.neshan.org/v5/reverse` (مستقیم از Client، هدر
    `Api-Key`) استان/شهر/آدرس را تلاش می‌کند خودکار پر کند. اگر
    Reverse Geocoding شکست بخورد یا فیلدی نداشته باشد، فقط Lat/Lng را
    برمی‌گرداند و بقیه فیلدها دستی می‌مانند — دقیقاً طبق نکته صریح سند.
    بارگذاری SDK با `import()` پویا داخل `useEffect` است (نه Import
    ایستا) چون کتابخانه به `window` نیاز دارد و باید کاملاً از SSR
    Next.js کنار گذاشته شود.
  - فرم سفارش (`order-form.tsx`) و نمایش جزئیات سفارش
    (`order-detail-card.tsx`) هر دو به‌روزرسانی شدند: دیگر Input آزاد
    برای استان/شهر ندارند، و اگر Lat/Lng ثبت شده باشد لینک «نمایش روی
    نقشه نشان» نمایش داده می‌شود.
  - Type Shim در `src/types/neshan-maps-platform-leaflet.d.ts` چون
    پکیج رسمی نشان فایل `.d.ts` عرضه نمی‌کند.
  - ⚠️ **Address Book مستقل مشتری** (چند آدرس ذخیره‌شده به ازای هر
    مشتری، انتخاب از میان آن‌ها در Checkout) هنوز طراحی نشده — این در
    Scope فعلی نبود چون Checkout عمومی هنوز وجود ندارد (Storefront).
    وقتی Storefront/Cart (Phase 6-7) ساخته شود، این زیرساخت
    (`ProvinceCitySelect`/`NeshanMapPicker`) مستقیماً در آن فرم هم
    قابل استفاده مجدد است؛ فقط یک Model `Address` جدا با `customer`
    Ref لازم می‌شود.
- ❌ ~~Storefront Product APIs~~ **[حذف شد به دستور صریح کارفرما —
  نگاه کنید بخش «In Progress»]** — این چهار Route قبلاً ساخته شده
  بودند ولی همراه با کل کار Storefront مرحله ۱ حذف شدند. توضیحات زیر
  فقط به‌عنوان یادداشت طراحی برای بازسازی احتمالی آینده نگه داشته
  شده‌اند، **این Routeها دیگر در پروژه وجود ندارند:**
  (بند ۶ سند Audit) — چهار Route عمومی
  (بدون Auth، اولین‌بار در Phase 2 با social-links شروع شد) که همگی
  فقط محصولات `published`/حذف‌نشده را برمی‌گردانند:
  - `GET /api/v1/products/latest` — ساده، `Product.paginate` با
    `sort: createdAt desc`.
  - `GET /api/v1/products/best-discounts` — چون تخفیف می‌تواند
    Percent یا Amount ثابت باشد، «درصد مؤثر» فقط بعد از محاسبه با
    قیمت واقعی هر Variant مشخص می‌شود (نه با یک Query ساده روی
    Mongo)؛ کاندیدها (محصولات با حداقل یک Variant تخفیف‌دار) با Query
    محدود می‌شوند، محاسبه/مرتب‌سازی/Pagination در لایه Application.
    ⚠️ TODO بهینه‌سازی آینده در صورت رشد کاتالوگ: یک فیلد
    denormalized مثل `maxDiscountPercent` روی خود سند Product نگه
    داشته و Index شود.
  - `GET /api/v1/products/best-selling` — Aggregation واقعی روی
    `Order` (نه Mock): مجموع `quantity` هر محصول در سفارش‌های غیر
    `cancelled`/`returned`. معیار در ثابت `EXCLUDED_STATUSES` نگه
    داشته می‌شود تا تغییرش در آینده ساده باشد (طبق درخواست صریح سند
    «باید مشخص و قابل توسعه باشد»).
  - `GET /api/v1/products/amazing-offers` — همان تعریف
    `getAmazingOfferStatus === "active"` (که Dashboard هم استفاده
    می‌کند) به‌عنوان شرط Query تکرار شده (`isActive` + بازه
    `startAt`/`endAt`) تا فیلتر در سطح DB انجام شود، نه بعد از
    بارگذاری کامل. جدا از `GET /api/v1/amazing-offers` داخل Dashboard
    (که Auth دارد و همه رکوردها را برای مدیریت نشان می‌دهد).
  - تابع مشترک خالص `buildPublicProductSummary`
    (`src/lib/storefront/product-summary.ts`) شکل خروجی هر ۴ API را
    یکسان می‌کند؛ ۷ تست Unit دارد.
  - همه ۴ API: Pagination، Zod Validation روی Query، بدون N+1 (یک
    Aggregation/Query در هر درخواست، نه یک Query به ازای هر محصول).
- ✅ Cart (بند ۷ سند Audit) — طراحی و پیاده‌سازی کامل:
  - **تصمیم معماری — فقط Authenticated Cart، بدون Guest Cart فعلاً:**
    سیستم OTP فعلی (`/api/v1/auth/otp/verify`) از قبل برای *هر* شماره
    موبایل کار می‌کند و اگر کاربر جدید باشد با نقش `customer` ساخته
    می‌شود — یعنی زیرساخت Login عمومی مشتری از قبل وجود دارد، فقط UI
    عمومی (Storefront) هنوز نیست. پس تصمیم گرفتم Cart فقط برای
    `user` احراز‌هویت‌شده باشد (`Cart.user` یکتا و اجباری). طبق
    درخواست صریح سند، این تصمیم این‌جا مستند است و مسیر افزودن Guest
    Cart در آینده مشخص شده: کافی است `user` اختیاری شود + یک
    `guestToken` اضافه شود + یک مرحله Merge روی Login — هیچ‌کدام از
    `items[]`/موتور قیمت‌گذاری تغییر نمی‌کند چون کاملاً از هویت مالک
    مستقل‌اند.
  - `Cart` Model: `user` (یکتا) + `items[]` (هر Item: `product`,
    `variantId`, `quantity`, و فیلدهای قیمتی که **هرگز از Client
    نمی‌آیند**) + `cartTotal`.
  - `recomputeCartItem` (`src/lib/cart/recompute-cart-item.ts`) —
    تابع **خالص** که قلب منطق قیمت‌گذاری/در‌دسترس‌بودن یک Item است؛
    فقط از روی وضعیت *زنده* Variant تصمیم می‌گیرد (بند ۹-۱۳: «Cart
    نباید به قیمت‌های قدیمی Client اعتماد کند»). ۱۱ تست Unit — دقیقاً
    سناریوهای خواسته‌شده در بند تست سند (Product/Variant حذف‌شده،
    غیرفعال، موجودی ناکافی، تغییر قیمت، صفر بودن موجودی، و...).
  - `recalculateCart` (`src/lib/cart/cart-service.ts`) — با **یک**
    Query تمام محصولات داخل Cart را می‌گیرد (نه N+1)، `recomputeCartItem`
    را برای هر Item صدا می‌زند، و `cartTotal` را از نو می‌سازد. در هر
    عملیات (GET/POST/PATCH/DELETE Item/`validate`) صدا زده می‌شود —
    یعنی قیمت/موجودی همیشه Real-time است، دقیقاً طبق بند ۱۴.
  - APIها (همه با `requireAuthenticatedUser` — نه `requireApiUser`،
    چون نقش `customer` هیچ Permission ای در RBAC ندارد و RBAC فقط
    برای دسترسی Dashboard طراحی شده بود):
    - `GET /api/v1/cart`
    - `POST /api/v1/cart/items` — قبل از افزودن، وجود/فعال‌بودن
      Product/Variant و کفایت موجودی صریحاً چک می‌شود (نه فقط بعداً
      در Recalculate)؛ اگر همان Variant از قبل در Cart باشد، تعداد
      Merge می‌شود نه یک ردیف تکراری.
    - `PATCH /api/v1/cart/items/:itemId`
    - `DELETE /api/v1/cart/items/:itemId`
    - `DELETE /api/v1/cart`
    - `POST /api/v1/cart/validate` — دقیقاً همان `recalculateCart`،
      برای فراخوانی صریح پیش از Checkout.
  - **Cart در حال حاضر هیچ موجودی را Reserve نمی‌کند** — موجودی فقط
    در لحظه Add/Update چک می‌شود، طبق دستور صریح سند («صرفاً موجودی را
    رزرو نکن مگر معماری صراحتاً Reservation داشته باشد»).
  - ⚠️ **خارج از Scope این Phase (طبق تأیید صریح کاربر، فقط Phase ۲
    تا ۷):** ادغام Cart با Coupon/Category Discount/Amazing
    Offer/Wallet، اتصال Cart به فرآیند Order Creation واقعی
    (Checkout)، و مدیریت Race Condition در لحظه Checkout — این‌ها
    دقیقاً Phase 8 خود سند («Integration بین Cart، Discount،
    Inventory و Wallet») هستند و باید جداگانه تأیید شوند.
- ✅ Phase 8 (بخش Discount) — هماهنگی Cart با Coupon:
  - `Cart.appliedCoupon` — فقط یک ارجاع سبک (`{coupon, code}`)؛ مبلغ
    واقعی تخفیف **هرگز Persist نمی‌شود** و هر بار در `recalculateCart`
    از نو محاسبه می‌شود، دقیقاً به همان دلیل قیمت هر Item (بند ۹-۱۳).
  - از همان توابع خالص موجود Order (`validateCouponEligibility` و
    `computeCouponDiscount` در `src/lib/discounts/`) استفاده شد — نه
    منطق موازی جدید. `eligibleAmount` همان `cart.cartTotal` است که
    دقیقاً معادل `subtotal` سفارش واقعی است (بعد از تخفیف Variant، قبل
    از تخفیف Coupon) — یعنی عددی که در Cart دیده می‌شود، در Checkout
    واقعی هم تکرار خواهد شد.
  - `POST /api/v1/cart/coupon` (اعمال) و `DELETE /api/v1/cart/coupon`
    (حذف). عمداً **هیچ‌چیز روی `Coupon.usedCount`/`CouponRedemption`
    ثبت نمی‌شود** — «استفاده واقعی» فقط لحظه ثبت سفارش واقعی اتفاق
    می‌افتد (دقیقاً مثل قبل)، وگرنه سبدهایی که هرگز خرید نمی‌شوند
    ظرفیت کد تخفیف را هدر می‌دادند.
  - هر بار `recalculateCart` صدا زده می‌شود، کد تخفیف اعمال‌شده
    (اگر باشد) هم دوباره اعتبارسنجی می‌شود؛ اگر Itemها عوض شده باشند
    و دیگر حداقل مبلغ رعایت نشود، یا کد منقضی/غیرفعال شده باشد، خودش
    را از Cart پاک می‌کند. همین‌جا اعمال چندباره تخفیف (بند ۸) هم غیر
    ممکن است، چون همیشه حداکثر یک کد فعال روی Cart وجود دارد.
  - `serializeCart` حالا `appliedCoupon`, `discountAmount`, و
    `grandTotal` (= `cartTotal - discountAmount`) هم برمی‌گرداند.
  - ⚠️ **Amazing Offer روی Cart اعمال نشد** (فقط Coupon): چون
    Amazing Offer در حال حاضر یک تخفیف روی خود Variant نیست، بلکه یک
    رکورد جدا با بازه زمانی است (`src/models/AmazingOffer.ts`) که در
    Order Creation فعلی هم اصلاً استفاده نمی‌شود (`amazing-offers`
    API که در Phase 6 ساختیم فقط برای *نمایش* در Storefront است). قبل
    از اتصال آن به Cart باید مشخص شود Amazing Offer دقیقاً چطور باید
    با تخفیف عادی Variant و Coupon تعامل کند (اولویت؟ Exclusive؟) —
    این یک تصمیم معماری با اثر گسترده است که باید جداگانه تأیید شود،
    نه چیزی که بشود بدون هماهنگی حدس زد.
- ⚠️ **Phase 8 (بخش Wallet) — انجام نشد، نیازمند تصمیم شما:**
  طبق Audit خود Phase 1، سیستم Wallet **اصلاً وجود ندارد** (نه Model،
  نه Balance، نه Transaction). «هماهنگی Cart با Wallet» در سند به
  این معناست که در Checkout بشود بخشی/کل مبلغ را از Wallet پرداخت
  کرد — این نیازمند طراحی یک زیرسیستم مالی کامل (Model Wallet،
  Transaction Log، قوانین Top-up/Refund/تنظیم توسط ادمین) است، نه
  یک تغییر کوچک روی Cart. ساختار فعلی Cart (`cartTotal`/`grandTotal`
  به‌عنوان یک عدد واحد نهایی) هیچ مانعی برای Payment Split در آینده
  ایجاد نمی‌کند — یعنی معماری فعلی خودش را قفل نکرده — اما ساخت خود
  Wallet باید یک تصمیم/Task جداگانه با تأیید صریح شما باشد.
- ✅ Phase 8 (بخش Amazing Offer در Cart) — تصمیم شما: «بیشترین
  تخفیف بین این دو انتخاب شود». `recomputeCartItem` حالا یک پارامتر
  چهارم اختیاری `amazingOffer` می‌گیرد؛ اگر شگفت‌انگیز *زنده*ای
  (isActive + داخل بازه startAt/endAt) روی همان Variant باشد، قیمت
  نهایی هر دو منبع (تخفیف عادی Variant، تخفیف شگفت‌انگیز) محاسبه و
  کمترین آن‌ها (= بیشترین تخفیف) انتخاب می‌شود — هرگز هر دو با هم
  جمع نمی‌شوند (بند ۸: «مراقب باش Discount چند بار اعمال نشود»).
  `recalculateCart` یک Query اضافه برای شگفت‌انگیزهای زنده مربوط به
  محصولات داخل Cart می‌زند (نه N+1). ۴ تست جدید اضافه شد (۱۵ تست کل
  در `recompute-cart-item.test.ts`).
- ✅ Phase 8 (بخش Wallet) — نسخه ساده طبق تصمیم صریح شما: **بدون
  درگاه پرداخت، فقط موجودی + تعدیل دستی توسط ادمین**:
  - `Wallet` (`user` یکتا، `balance >= 0`) + `WalletTransaction`
    (Append-only، شبیه الگوی `ActivityLog`: هر تغییر با نوع، مبلغ،
    موجودی بعد از تراکنش، دلیل، و کدام ادمین انجام داده ثبت می‌شود).
  - `adjustWalletBalance` — تعدیل با `findOneAndUpdate` + `$inc`
    **Atomic** روی خود Mongo؛ برای کاهش موجودی، شرط
    `balance >= amount` داخل همان Query است (نه یک چک جدا قبل از
    نوشتن) — یعنی حتی دو تعدیل هم‌زمان هرگز موجودی را منفی نمی‌کنند؛
    Race Condition این‌جا از نظر ساختاری غیرممکن است.
  - `checkWalletAdjustment` — تابع خالص برای پیام خطای فوری/تست
    (۶ تست).
  - RBAC: `WALLET_READ` (Staff+)، `WALLET_MANAGE` (Admin+، فقط
    ادمین می‌تواند موجودی را تغییر دهد).
  - APIها: `GET /api/v1/wallet` (خود کاربر، `requireAuthenticatedUser`
    — آماده برای استفاده آینده Storefront)، `GET
    /api/v1/wallets/:userId` (Staff، مشاهده کیف پول یک مشتری خاص)،
    `POST /api/v1/wallets/:userId/adjust` (Admin، افزایش/کاهش دستی).
  - UI: بخش «کیف پول» به صفحه جزئیات مشتری
    (`/dashboard/customers/[id]`) اضافه شد — نمایش موجودی، فرم تعدیل،
    تاریخچه تراکنش‌ها.
  - **Cart هنوز مستقیماً به Wallet وصل نشده** (طبق تصمیم قبلی، چون
    Checkout واقعی هنوز وجود ندارد)؛ این زیرساخت پایه است که وقتی
    Checkout ساخته شود (خارج از Scope فعلی)، «پرداخت با کیف پول» یا
    «پرداخت ترکیبی» رویش سوار می‌شود.
- ✅ Phase 9 — Testing: پوشش تست برای همه چیزهایی که در این
  Task (Phase 2 تا 8) ساخته شد کامل شد — با یک محدودیت مهم که باید
  شفاف باشد:
  - **نوع تست‌های این پروژه از قبل (Phase 7 به قبل) Unit Test روی
    توابع خالص + Zod Schema است** — هیچ زیرساخت Integration/API Test
    واقعی (مثل `mongodb-memory-server` برای اجرای واقعی Route‌ها با
    یک DB واقعی در CI) در پروژه وجود ندارد؛ `vitest.config.ts` با
    `environment: "node"` فقط منطق خالص را اجرا می‌کند. بنابراین
    «Integration Test»/«API Test» به شکلی که سند خواسته (تست کامل یک
    Request واقعی HTTP از ابتدا تا انتها با DB واقعی) در این Phase
    ساخته **نشد** — این یک Task جداگانه (راه‌اندازی زیرساخت تست) است
    که باید صریحاً تأیید شود، نه چیزی که بشود ضمنی اضافه کرد.
  - **آنچه واقعاً اضافه شد:** تست‌های Unit برای تمام Zod Schema های
    جدیدی که در این جلسه ساخته شدند و قبلاً تست نداشتند:
    `src/lib/validations/cart.test.ts` (۱۰ تست — Quantity نامعتبر،
    ObjectId نامعتبر، فیلد گمشده)، `wallet.test.ts` (۸ تست —
    مبلغ صفر/منفی/اعشاری، دلیل کوتاه)، `storefront-products.test.ts`
    (۵ تست — Pagination نامعتبر)، `orders.test.ts` (۷ تست — دقیقاً
    سناریوی «Lat/Lng خارج از بازه مجاز» از بند تست سند، روی
    `shippingAddressSchema` که اکنون Export شده).
  - جمع کل تست‌ها از ۱۴۰ به **۱۷۰** رسید.
  - سناریوهای Cart خواسته‌شده در سند (Add/Increase/Decrease/Remove،
    Empty Cart، Product/Variant Unavailable، Insufficient Inventory،
    Price Changed، Discount Changed، Deactivated) همگی از قبل در
    `recompute-cart-item.test.ts` (Phase 7-8) پوشش داده شده بودند —
    چون این تابع خالص دقیقاً همان منطقی است که همه این سناریوها را
    تصمیم می‌گیرد؛ سناریوی «Concurrent Checkout» قابل تست نیست چون
    Checkout واقعی هنوز وجود ندارد.
  - سناریوهای Address/Map سند: «انتخاب استان/شهر» و «شهر نامرتبط با
    استان» در سطح UI (`ProvinceCitySelect`) با انتخاب از Dropdown
    اجرایی است، نه ورودی آزاد — این پروژه از قبل کامپوننت React را
    Unit Test نمی‌کند (بدون `jsdom`/Testing Library)، پس تستی برای
    خود کامپوننت اضافه نشد. **⚠️ یافته مهم این Phase:** چون
    `Order.shippingAddress` نام‌ها را ذخیره می‌کند (نه ID)، هیچ
    اعتبارسنجی سمت سرور وجود ندارد که «شهر واقعاً متعلق به همان استان
    است» — این کنترل فقط در UI (Dropdown وابسته) تضمین می‌شود، نه در
    API. تصمیم گرفتم این را نسازم چون به Query کردن نام (نه ID) نیاز
    دارد که شکننده است (تفاوت فاصله/نویسه)؛ به‌جایش این‌جا مستند شد.
- ✅ Phase 10 — Documentation نهایی:
  - `docs/API.md` — مستندات کامل تمام APIهای جدید Phase 2 تا 8
    (Social Links، Province/City+Import، Neshan، Address، ۴ API
    عمومی محصول Storefront، Cart+Coupon، Wallet)؛ شامل Method، Path،
    سطح دسترسی، شکل Request/Response، و قوانین کلیدی هر بخش.
  - `README.md` — کاملاً به‌روزرسانی شد (نسخه قبلی از زمان
    Bootstrap اولیه پروژه مانده بود و می‌گفت «هنوز هیچ Feature
    پیاده‌سازی نشده» و «هنوز Test نوشته نشده» — که دیگر درست نبود).
    اکنون Tech Stack، Environment Variables (شامل
    `NEXT_PUBLIC_NESHAN_API_KEY`)، Git Workflow (اصلاح شد به
    «مستقیم روی main»، نسخه قبلی همچنان می‌گفت «دو Branch جدا»)،
    و وضعیت واقعی فعلی پروژه را نشان می‌دهد.
  - `.env.example` از Phase 4 به بعد به‌روز نگه داشته شده (بدون
    نیاز به تغییر بیشتر در این Phase).
- ✅ Checkout واقعی — Cart متصل به Order Creation + پرداخت ترکیبی:
  - **Refactor بدون تغییر رفتار:** منطق واقعی ایجاد سفارش از
    `POST /api/v1/orders` (که فقط Staff با `ORDERS_UPDATE` صدا
    می‌زند) به یک سرویس مشترک منتقل شد:
    `src/lib/orders/create-order.ts` (`createOrder()`، خطاها با
    `OrderCreationError` شامل `status`). همچنین منطق شروع پرداخت از
    `POST /api/v1/payments/initiate` به
    `src/lib/payment/initiate-order-payment.ts`
    (`initiateOrderPayment()`) منتقل شد. هر دو Route قدیمی حالا فقط
    Auth+Validation دارند و همان تابع مشترک را صدا می‌زنند — رفتار
    قبلی‌شان کاملاً حفظ شد، فقط Duplicate از بین رفت.
  - **`POST /api/v1/checkout`** — اولین Endpoint واقعی Checkout
    پروژه، با `requireAuthenticatedUser` (نه یک Permission RBAC،
    چون خود مشتری صاحب سفارش است):
    1. Cart کاربر را بازمحاسبه می‌کند (دقیقاً مثل
       `cart/validate`) — رد می‌کند اگر خالی باشد یا Itemی
       `isAvailable: false` داشته باشد.
    2. Itemهای Cart را با `createOrder()` (همان تابع مشترک Dashboard)
       به یک سفارش واقعی تبدیل می‌کند — یعنی همان بازمحاسبه قیمت از
       DB، رزرو Atomic کد تخفیف، و کسر موجودی که از قبل در
       Dashboard تست‌شده بود، این‌جا هم عیناً اجرا می‌شود؛ کد تخفیف
       اعمال‌شده روی Cart (`cart.appliedCoupon`) مستقیماً به
       `createOrder` پاس داده می‌شود.
    3. بعد از موفقیت، Cart را کامل خالی می‌کند.
    4. اگر `paymentMethod !== "cash"`، بلافاصله
       `initiateOrderPayment()` را با همان `useWallet` که کاربر
       فرستاده صدا می‌زند (پرداخت ترکیبی Wallet+درگاه، بدون یک
       Round-trip HTTP اضافه به Route دیگر).
    5. اگر ایجاد سفارش موفق بود ولی شروع پرداخت شکست خورد، سفارش را
       از دست نمی‌دهیم — پاسخ ۲۰۱ با `payment: null` و
       `paymentError` برمی‌گردد؛ مشتری بعداً می‌تواند دوباره تلاش کند.
  - هزینه ارسال را سرور حساب می‌کند و عدد مرورگر نادیده گرفته می‌شود (FIX-004، بخش ۲).
  - ۶ تست جدید Validation برای `checkoutSchema` — ۱۸۹ تست کل.
- ✅ Wallet — تکمیل به نسخه قابل استفاده کامل (طبق درخواست صریح
  کارفرما، فراتر از نسخه ساده Phase 8):
  - **واریز (Top-up):** `WalletTopup` (مدل جدا از `Payment` — چون
    `Payment.order` اجباری است و شارژ کیف پول به هیچ سفارشی وصل
    نیست). `POST /api/v1/wallet/topup` یک Session زرین‌پال می‌سازد
    (دقیقاً همان الگوی `payments/initiate`)؛
    `GET /api/v1/wallet/topup/callback` (عمومی، بدون Auth — چون
    زرین‌پال مرورگر خود کاربر را برمی‌گرداند) بعد از Verify واقعی با
    زرین‌پال، موجودی را با همان `adjustWalletBalance` مشترک اعتبار
    می‌دهد. صفحه نتیجه: `/wallet/topup/result`.
  - **درخواست برداشت (تسویه به کارت/شبا):** `WithdrawalRequest` —
    چون هیچ API واقعی Payout خودکار وصل نیست، این یک صف بررسی دستی
    است: مبلغ همان لحظه ثبت درخواست Atomic کسر می‌شود (نه لحظه تأیید
    ادمین) تا کاربر نتواند با چند درخواست هم‌زمان بیشتر از موجودی
    واقعی‌اش خرج کند؛ اگر رد شود مبلغ برمی‌گردد.
    `POST /api/v1/wallet/withdrawals` (خود کاربر)،
    `GET /api/v1/wallets/withdrawals` + `POST
    /api/v1/wallets/withdrawals/:id/review` (Admin، `WALLET_MANAGE`).
    UI: صفحه صف بررسی در `/dashboard/wallets/withdrawals` (لینک در
    Nav اصلی Dashboard اضافه شد، نه زیرمجموعه Settings، چون یک Action
    Queue است نه یک تنظیم).
  - **پرداخت ترکیبی (Wallet + Zarinpal):** `POST
    /api/v1/payments/initiate` حالا یک فیلد اختیاری `useWallet`
    می‌گیرد. اگر true باشد، تا سقف موجودی واقعی کیف پول مشتری از
    مبلغ باقی‌مانده کسر می‌شود (Atomic) و فقط باقیمانده واقعی به
    زرین‌پال فرستاده می‌شود؛ اگر کل مبلغ را کیف پول پوشش دهد، اصلاً
    به درگاه نیاز نیست. `Payment` یک فیلد جدید `walletAmount` گرفت
    (Additive، پیش‌فرض ۰، سازگار با رکوردهای قدیمی) تا سهم کیف پول از
    سهم درگاه جدا بماند.
  - **⚠️ نکته صحت مالی مهم که اضافه شد:** اگر بعد از کسر بخش کیف پول،
    تلاش درگاه شکست بخورد یا کاربر لغو کند،
    `payments/callback` همان بخش کیف پول را خودکار برمی‌گرداند —
    وگرنه مشتری بابت یک تلاش پرداخت ناموفق واقعاً پول از دست می‌داد.
    این جبران دقیقاً یک‌بار اتفاق می‌افتد (به کمک همان Guard موجود که
    از پردازش دوباره یک Payment که قبلاً به `failed` رفته جلوگیری
    می‌کند).
  - ۲۱ تست جدید Validation (Topup/Withdrawal/Review) — ۱۸۳ تست کل.
  - RBAC از قبل موجود (`WALLET_READ`/`WALLET_MANAGE`) بدون تغییر
    دوباره استفاده شد.
- ✅ Audit / Activity Log (بند ۵۳): مدل `ActivityLog` Append-only
  (بدون API ویرایش/حذف — یک Audit Trail واقعی باید غیرقابل‌دستکاری
  بماند)؛ `actorName` به‌صورت Snapshot ذخیره می‌شود نه Populate زنده،
  تا اگر بعداً نام کاربر عوض شد یا حذف شد، متن لاگ خوانا بماند؛ ثبت
  Best-effort دقیقاً با همان الگوی پیامک سفارش (شکست لاگ هرگز عملیات
  اصلی را متوقف نمی‌کند)؛ فعلاً روی رویدادهای زیر Wire شده: تغییر
  نقش/وضعیت کاربر، تغییر وضعیت سفارش، ساخت/ویرایش/حذف Coupon، ویرایش
  تنظیمات پاداش پرداخت، ساخت/ویرایش/حذف Amazing Offer؛ صفحه نمایش در
  `/dashboard/settings/activity-log` (فقط خواندنی، Permission
  اختصاصی `ACTIVITY_LOG_READ`، Admin+)
- ✅ محتوای سایت (درباره ما / تماس با ما / سوالات متداول) — درخواست
  صریح کارفرما، همان الگوی Social Links (اولین Route عمومی پروژه):
  - `AboutUs` (Singleton، `src/models/AboutUs.ts`): `title`, `content`,
    `imageUrl` (اختیاری، فقط لینک — بدون آپلود اختصاصی Cloudinary).
  - `ContactUs` (Singleton، `src/models/ContactUs.ts`): `phone`,
    `secondaryPhone`, `email`, `address`, `workingHours`, و
    `latitude`/`longitude` اختیاری — فرم Dashboard از همان
    `NeshanMapPicker` مرحله ۵ سند Audit استفاده مجدد می‌کند (بدون هیچ
    منطق نقشه جدید) تا موقعیت فروشگاه انتخاب شود. همچنین ۵ فیلد لینک
    اختیاری (`supportAdminLink`, `telegramLink`, `whatsappLink`,
    `rubikaLink`, `eitaaLink`) — درخواست صریح کارفرما برای استفادهٔ
    بعدی در دکمه‌های تماس سریع Storefront (کارفرما بعداً مشخص می‌کند
    دقیقاً کجا)؛ فعلاً فقط در Dashboard ذخیره می‌شوند و هیچ‌جای
    Storefront به آن‌ها Wire نشده — با `SocialLinks` (که برای فوتر/
    شبکه‌های اجتماعی عمومی فروشگاه است) اشتباه گرفته نشود، این‌ها
    مخصوص «تماس با ما»/پشتیبانی‌اند.
  - `Faq` (لیست معمولی، `src/models/Faq.ts`، الگوی `Color`):
    `question`, `answer`, `isActive`, `sortOrder` — CRUD کامل.
  - APIها: `GET/PATCH /api/v1/about-us`, `GET/PATCH
    /api/v1/contact-us`, `GET/POST /api/v1/faqs`, `PATCH|DELETE
    /api/v1/faqs/:id`. هر سه `GET` عمداً بدون Auth (هم Dashboard هم
    Storefront آینده مصرف می‌کنند، داده حساس نیست)؛ نوشتن با
    `SETTINGS_MANAGE` محافظت می‌شود (پرمیشن جدیدی اضافه نشد — از
    همان Permission تنظیمات محتوایی موجود استفاده شد).
  - UI: `/dashboard/settings/about-us`, `/dashboard/settings/contact-us`,
    `/dashboard/settings/faq` (لیست + Modal ساخت/ویرایش، دقیقاً الگوی
    `ColorsManager`/`ColorFormModal`)؛ لینک هر سه به صفحه اصلی
    `/dashboard/settings` اضافه شد.
  - ۲۰ تست Unit جدید برای سه Validation Schema (`about-us.test.ts`,
    `contact-us.test.ts`, `faqs.test.ts`) — ۲۰۹ تست کل.

- ✅ **مدیریت مالی — Phase 1 (بانک‌ها + چک‌های دریافتی)** — طبق سند
  «Master Prompt — Financial Management, Check Management & Order
  Payments»، فقط Phase 1 (چک‌های دریافتی) اجرا شد؛ Phase 2 (روش‌های
  دریافت وجه + اتصال Payment↔Check↔Order) منتظر تأیید صریح کارفرماست:
  - `Bank` (`src/models/Bank.ts`): `name` (unique)، `logoUrl`/
    `logoPublicId` (آپلود Cloudinary، پوشه جدید `saghchi-carpet/banks`)،
    `isActive`، `sortOrder`. بدون DELETE — فقط غیرفعال‌سازی (چون چک‌های
    قدیمی ممکن است ارجاع داشته باشند).
  - `Check` (`src/models/Check.ts`): بانک، صادرکننده (نام/نام‌خانوادگی/
    کدملی)، دریافت‌کننده (ref User، محدود به role=admin|super_admin)،
    ضامن اختیاری، شماره تماس، تاریخ دریافت/سررسید، مبلغ (Number،
    تومان)، سری چک، شناسه چک (هر دو حداکثر ۶ رقم)، شناسه صیادی (دقیقاً
    ۱۶ رقم)، `status` (enum قابل توسعه در
    `src/lib/constants/check-status.ts` — فقط `not_registered` /
    `registered` / `returned` / `transferred` در این Phase فعال است)،
    `transferredTo`، `returnInfo`. **بدون DELETE در API** — عودت/انتقال
    Status را تغییر می‌دهند و در `returnInfo`/`transferredTo` ثبت
    می‌شوند، رکورد هرگز حذف نمی‌شود (Audit Trail کامل طبق الزام سند).
    اتصال به `Order`/`Payment` عمداً در این مدل نیست — طبق سند این
    اتصال متعلق به `Payment` در Phase ۲ است.
  - APIها: `GET/POST /api/v1/banks`, `PATCH /api/v1/banks/:id`,
    `GET/POST /api/v1/checks`, `GET/PATCH /api/v1/checks/:id`,
    `POST /api/v1/checks/:id/return`, `POST /api/v1/checks/:id/transfer`.
  - Permissionهای جدید: `BANKS_READ`, `BANKS_MANAGE`, `CHECKS_READ`,
    `CHECKS_CREATE`, `CHECKS_UPDATE`, `CHECKS_RETURN`,
    `CHECKS_TRANSFER` (Staff فقط READ، Admin+ همه).
  - اعتبارسنجی کد ملی ایرانی: `src/lib/utils/national-id.ts`
    (الگوریتم Checksum استاندارد ۱۰ رقمی، Pure Function، تست‌شده).
  - مبلغ به حروف: `src/lib/utils/number-to-words.ts` — از مقدار
    عددی تولید می‌شود (طبق الزام سند، بدون ذخیره تکراری در DB).
  - آپلود لوگوی بانک از همان مسیر Signed Upload موجود پروژه استفاده
    می‌کند؛ `/api/v1/uploads/sign` یک پارامتر `target` («product-image»
    پیش‌فرض یا «bank-logo») گرفت تا پوشه/Permission را انتخاب کند —
    بدون هیچ Route موازی جدید برای امضای آپلود.
  - Activity Log: `check.created`, `check.updated`, `check.returned`,
    `check.transferred` با همان سیستم `ActivityLog` موجود ثبت می‌شوند.
  - UI: `/dashboard/settings/banks` (لیست + Modal + آپلود لوگو +
    فعال/غیرفعال)، `/dashboard/checks` (لیست با Search/Filter/
    Pagination)، `/dashboard/checks/new` (فرم ثبت)،
    `/dashboard/checks/:id` (جزئیات + دکمه‌های عودت/انتقال — فقط روی
    وضعیت `registered` نمایش داده می‌شوند). آیتم ناوبری جدید
    «چک‌های دریافتی» در `dashboard-nav.ts`.
  - ۴۳ تست Unit جدید (`national-id.test.ts`, `number-to-words.test.ts`,
    `checks.test.ts`, `banks.test.ts`) — ۲۵۲ تست کل، همه سبز.
  - Build/TypeScript/ESLint هر سه سبز.

- ✅ **مدیریت مالی — Phase 2 (روش‌های دریافت وجه + اتصال
  Payment↔Check↔Order)** — طبق تأیید صریح کارفرما اجرا شد:
  - `CardAccount` (`src/models/CardAccount.ts`): کارت/حساب بانکی
    فروشگاه برای دریافت کارت‌به‌کارت — `cardNumber` (۱۶ رقم)،
    `accountNumber`، `ownerName`، `isActive`. بدون DELETE (مثل Bank).
  - `PosTerminal` (`src/models/PosTerminal.ts`): کارتخوان — `name`،
    `bank` (ref Bank، استفاده مجدد از همان مرجع بانک‌های Phase ۱)،
    `accountNumber`، `isActive`.
  - `Payment` توسعه یافت (Additive، بدون تغییر رفتار جریان Zarinpal
    موجود): فیلد جدید `method` (`zarinpal` | `cash` | `pos` |
    `card_transfer` | `check`)، `provider` مقدار جدید `"manual"`
    گرفت، رفرنس‌های اختیاری `posTerminal`/`cardAccount`/`check`، و
    Status جدید `"returned"` (برای Paymentِ نوع چک که چک متصل به آن
    عودت داده شده — هرگز حذف نمی‌شود، فقط از محاسبه دریافتی خارج
    می‌شود). Paymentهای دستی از `authority` ساختگی یکتا
    (`manual-<uuid>`) استفاده می‌کنند تا محدودیت unique قبلی دست‌نخورده
    بماند.
  - `Order.paidAmount` فیلد جدید (Additive) — فقط توسط
    `recalculateOrderPaymentTotals()`
    (`src/lib/payments/recalculate-order-payments.ts`) نوشته می‌شود:
    جمع Paymentهای `status: "paid"` این سفارش، و `remainingAmount` را
    از `totalAmount - paidAmount` بازمحاسبه می‌کند. **عمداً به مسیر
    آنلاین Zarinpal (`payments/callback`) وصل نشد** — طبق تصمیم
    مستندشده قبلی که موفقیت پرداخت آنلاین به‌تنهایی فیلدهای سفارش را
    تغییر نمی‌دهد؛ این تابع فقط زیرسیستم جدید پرداخت دستی را اداره
    می‌کند.
  - APIها: `GET/POST /api/v1/card-accounts`, `PATCH
    /api/v1/card-accounts/:id`, `GET/POST /api/v1/pos-terminals`,
    `PATCH /api/v1/pos-terminals/:id`, `GET/POST
    /api/v1/orders/:id/payments` (ثبت دریافت وجه دستی — نقدی/کارتخوان/
    کارت‌به‌کارت/چک؛ برای چک یا `checkId` یک چک ثبت‌شده موجود یا
    `newCheck` برای ثبت هم‌زمان چک جدید، دقیقاً طبق بند ۷ سند). مبلغ
    Payment نوع چک همیشه از `check.amount` سرور مشتق می‌شود، هرگز از
    Client گرفته نمی‌شود.
  - جلوگیری از تخصیص دوباره چک (بند ۹): قبل از ساخت Payment جدید از
    نوع چک، جست‌وجو می‌شود که آیا Payment فعال دیگری (`status !=
    "returned"`) از قبل به همان چک اشاره دارد.
  - اتصال به عودت چک (بند ۱۰): `checks/:id/return` حالا هر Payment
    متصل به آن چک را به `status: "returned"` می‌برد و بلافاصله
    `recalculateOrderPaymentTotals` سفارش مربوطه را صدا می‌زند —
    Payment/Check هرگز حذف نمی‌شوند (بند ۱۱).
  - Permission: پرمیشن جدیدی اضافه نشد — از `PAYMENTS_READ`/
    `PAYMENTS_MANAGE` موجود (که از قبل در RBAC تعریف شده بود ولی
    routeای از آن استفاده نمی‌کرد) برای CardAccount/PosTerminal/ثبت
    پرداخت دستی استفاده شد؛ طبق سند («اگر سیستم Permission فعلی
    ساختار متفاوتی دارد، با همان معماری موجود هماهنگ شو»).
  - Activity Log: رویداد جدید `order.payment_recorded` با همان سیستم
    `ActivityLog` موجود ثبت می‌شود؛ ثبت چک جدید در همین مسیر هم
    `check.created` را دوباره فراخوانی می‌کند (بدون Duplicate منطق —
    مستقیماً از همان الگوی Route چک‌ها).
  - UI: `/dashboard/settings/card-accounts`,
    `/dashboard/settings/pos-terminals` (لیست + Modal + فعال/غیرفعال،
    الگوی دقیق `BanksManager`)؛ در جزئیات سفارش، کامپوننت جدید
    `ManualPaymentsPanel` (بند ۱۱ سند: نمایش مبلغ کل / نقدی / کارتخوان
    / کارت‌به‌کارت / چک / مجموع پرداخت‌شده / باقی‌مانده + فرم «ثبت
    دریافت وجه» با انتخاب روش و برای چک، سوییچ «چک موجود» / «چک
    جدید»)؛ در جزئیات چک (بند ۱۴)، بخش «سفارش متصل» نمایش داده می‌شود
    اگر آن چک به Payment سفارشی وصل باشد.
  - ۱۹ تست Unit جدید (`card-accounts.test.ts`, `pos-terminals.test.ts`,
    `order-payments.test.ts`) — ۲۸۳ تست کل، همه سبز.
  - Build/TypeScript/ESLint هر سه سبز.

- ✅ **حذف پیامک خودکار وضعیت سفارش + دکمه ارسال دستی** — طبق درخواست
  کارفرما:
  - پیامک وضعیت سفارش دیگر خودکار ارسال نمی‌شود — نه در ثبت سفارش
    (`create-order.ts`) و نه در تغییر وضعیت
    (`orders/:id/status`). هر دو فراخوانی `sendOrderStatusSms` حذف
    شدند؛ خود تابع دست‌نخورده ماند (منطق پیام هنوز آنجاست).
  - Endpoint جدید: `POST /api/v1/orders/:id/notify-status` — پیامک
    وضعیت *فعلی* سفارش را برای مشتری ارسال می‌کند؛ Permission:
    `ORDERS_UPDATE`.
  - دکمهٔ «ارسال وضعیت به مشتری» در صفحهٔ جزئیات سفارش
    (`order-detail-card.tsx`) این Endpoint را صدا می‌زند و نتیجه
    (موفق/خطا) را زیر آن نمایش می‌دهد.
  - متن تأییدیهٔ تغییر وضعیت (Confirm Dialog) که به «ارسال خودکار
    پیامک» اشاره می‌کرد، به‌روزرسانی شد.

- ✅ **ارسال شماره کارت به مشتری (پیامکی)** — طبق درخواست کارفرما:
  - `CardAccount` توسعه یافت (Additive): `bank` (ref `Bank`) و
    `shabaNumber` اضافه شدند. هر دو در سطح Schema اختیاری‌اند (نه
    `required`) تا رکوردهای قدیمی‌تر بدون این دو فیلد هم بدون خطای
    Validation لود شوند؛ اما در Zod (`createCardAccountSchema`)
    هنگام ساخت کارت جدید هر دو الزامی‌اند.
  - `POST /api/v1/card-accounts/:id/send` — پیامک اطلاعات کارت
    (شماره کارت، شبا، نام بانک، نام صاحب حساب + نام فروشگاه) را به
    شماره موبایل واردشده ارسال می‌کند. اگر کارت هنوز بانک/شبا نداشته
    باشد، خطای واضح برمی‌گرداند (نه ارسال ناقص).
  - **متن پیامک قابل تغییرِ آسان**: کل قالب پیام در یک فایل مجزا
    تعریف شده — `src/lib/sms/card-share-message.ts`
    (`buildCardShareMessage`) — شامل ثابت `STORE_NAME` (فعلاً «سرای
    فرش سَقَطچی»). برای تغییر متن یا نام فروشگاه در آینده، فقط همین
    یک فایل ویرایش می‌شود؛ هیچ Route یا Componentای نیازی به تغییر
    ندارد.
  - منطق مشترک ارسال HTTP به sms.ir (که قبلاً فقط داخل
    `send-order-status-sms.ts` بود) به `src/lib/sms/send-bulk-sms.ts`
    منتقل شد تا بین «پیامک وضعیت سفارش» و «پیامک اطلاعات کارت»
    Duplicate نشود؛ `sendOrderStatusSms` بدون تغییر رفتار/امضا روی
    همان تابع مشترک بازنویسی شد (تست موجودش دست‌نخورده سبز است).
  - UI: در `CardAccountsManager` دکمهٔ ارسال (آیکن) روی هر ردیف؛
    Modal کوچک `SendCardAccountModal` برای گرفتن شماره موبایل مشتری.
    فرم کارت/حساب (`CardAccountFormModal`) فیلدهای بانک (Combobox) و
    شبا را هم گرفت.
  - ۲ تست Unit جدید برای `buildCardShareMessage` و `sendCardAccountSchema`
    — ۲۸۹ تست کل، همه سبز.
  - Build/TypeScript/ESLint هر سه سبز.
- ✅ **Brand (برند محصول)**: Entity کاملاً مستقل از Category (نه
  Variant، نه زیرمجموعه دسته‌بندی — طبق درخواست صریح کارفرما). مدل +
  Validation + RBAC (`BRANDS_*`) + API کامل (`GET/POST /api/v1/brands`،
  `PATCH/DELETE /api/v1/brands/[id]`، `GET /api/v1/brands/homepage`
  عمومی) + Dashboard (`BrandsManager` هم‌الگو با `BannersManager`،
  تصویر مربعی + Cropper هم‌الگو با `CategoryImageUploader`، Nav
  مستقل «برندها») + فیلد Brand (Combobox جدا از Category) در فرم
  محصول + `Product.brand` (Nullable/Optional، Additive-only) + نمایش
  در صفحه اصلی Storefront (`BrandsSection`، فقط `isActive &&
  showOnHomepage`). ۹ تست Unit جدید برای Validation برند — ۳۰۷ تست
  کل، همه سبز. Build/TypeScript/ESLint هر سه سبز.

- ✅ **صفحه Storefront «حساب من» (`/account`) — اولین صفحهٔ داخلی
  Storefront بعد از Homepage.** Server Component، مرز Authorization
  واقعی دارد (`getCurrentUser()` + `redirect("/login?redirect=/account")`
  اگر Login نباشد — هم‌الگو با `(dashboard)/dashboard/layout.tsx`).

  **فایل‌های جدید:**
  - `src/app/(storefront)/account/page.tsx`
  - `src/components/storefront/page-header.tsx` — هدر مشترک صفحات
    داخلی Storefront (دکمه بازگشت + عنوان، `router.back()`) —
    اولین مصرف‌کننده همین صفحه حساب است؛ صفحات بعدی (سفارش‌ها،
    کیف پول، …) هم از همین کامپوننت استفاده خواهند کرد.
  - `src/components/storefront/account-nav-row.tsx` — ردیف مشترک
    (آیکون رنگی + عنوان/توضیح + Badge اختیاری + فلش).
  - `src/components/storefront/account-logout-button.tsx` — همان
    Endpoint/الگوی `handleLogout` دشبورد، فقط مقصد بعد از خروج
    صفحه لاگین Storefront است.
  - `src/lib/constants/role-labels.ts` — برچسب فارسی نقش‌ها، از
    `dashboard-shell.tsx` استخراج شد (بدون Duplicate Code)؛
    `dashboard-shell.tsx` هم به همین فایل مشترک ارجاع داده شد.

  **داده‌های واقعی نمایش‌داده‌شده (بدون هیچ Mock/Badge ساختگی):**
  نام/موبایل/Badge نقش (فقط اگر نقش `customer` نباشد)، تعداد
  سفارش‌ها (`Order.countDocuments({ customer })`)، تعداد کدهای
  تخفیف استفاده‌شده (`CouponRedemption.countDocuments({ user })`)،
  موجودی کیف پول (`Wallet.findOne({ user })`، فرمت با
  `formatTomanGlyph`)، تعداد درخواست‌های برداشت در حال بررسی
  (`WithdrawalRequest.countDocuments({ user, status: "pending" })`
  — فقط اگر > ۰ باشد Badge قرمز نشان داده می‌شود، وگرنه اصلاً Badge
  رندر نمی‌شود).

  **آنچه از رفرنس بصری کارفرما عمداً پیاده‌سازی نشد** (چون پشت هیچ
  Model/Feature واقعی نیستند؛ هرکدام یک تصمیم معماری/Task جداست):
  - «آدرس‌های من» — Address Book مستقل مشتری هنوز طراحی نشده
    (نگاه کنید بخش ۱۴، ردیف Address).
  - «اطلاعات بانکی» — شماره کارت/شبا به‌صورت پروفایل دائمی کاربر
    ذخیره نمی‌شود؛ فقط per-درخواست داخل خود
    `WithdrawalRequest.destination` گرفته می‌شود.
  - بنر دعوت‌دوستان/Referral — چنین سیستمی اصلاً در پروژه وجود ندارد.
    **[به‌روزرسانی: ساخته شد — نگاه کنید بخش «سیستم دعوت دوستان»]**

  لینک‌های `/orders`، `/account/coupons`، `/wallet`،
  `/wallet/withdrawals` هنوز صفحه ندارند — هم‌الگو با
  `/search`/`/notifications`/`/support` در Top Bar (لینک از قبل
  ساخته می‌شود، صفحه مقصد در ماژول بعدی اضافه خواهد شد).

  تست‌ها: TS/ESLint/Vitest (۳۰۷ تست، بدون تست جدید چون هیچ تابع
  Pure جدیدی اضافه نشد)/Build همه سبز.

- ✅ **«آدرس‌های من» + «اطلاعات بانکی» اضافه شدند به `/account`.**
  کارفرما صریحاً خواست («حتما لازمه») بعد از این‌که در نسخه اول
  صفحه حساب کاربری این دو به‌خاطر نبود Model واقعی حذف شده بودند.

  **Model جدید:**
  - `src/models/Address.ts` — دفترچه آدرس مستقل مشتری (چند آدرس،
    `title`، `isDefault`). فیلدهای مشترک (`recipientName`،
    `phoneNumber`، `province`، `city`، `addressLine`، `postalCode`،
    `latitude`، `longitude`) عمداً همان نام‌ها و همان
    Validation Schema (`shippingAddressSchema` در
    `validations/orders.ts`, با `.extend()`) را با
    `Order.shippingAddress` دارند — تا وقتی Checkout بعداً ساخته شود
    تبدیل «آدرس ذخیره‌شده» به «Snapshot سفارش» بدون Mapping باشد.
  - `src/models/CustomerBankAccount.ts` — اطلاعات بانکی دائمی هر
    کاربر (یک رکورد به ازای هر کاربر، Upsert می‌شود). عمداً از
    `WithdrawalRequest.destination` جداست چون آن یک Snapshot لحظه
    درخواست است، نه پروفایل قابل‌تغییر (دلیل کامل داخل خود فایل Model
    مستند شده).

  **API جدید:**
  - `GET/POST /api/v1/addresses`، `PATCH/DELETE /api/v1/addresses/[id]`
    — مالکیت همیشه داخل خود Query (`{ _id, user }`) چک می‌شود.
    منطق `isDefault`: اولین آدرس کاربر خودکار پیش‌فرض می‌شود؛ حذف
    آدرس پیش‌فرض، جدیدترین آدرس باقی‌مانده را خودکار پیش‌فرض جدید
    می‌کند.
  - `GET/PUT /api/v1/account/bank-info` — همان الگوی Regex شماره
    کارت/شبای `createWithdrawalRequestSchema` با Export کردن
    `cardNumberRegex`/`ibanRegex` از `validations/wallet.ts` دوباره
    استفاده شد (بدون Duplicate).

  **صفحات جدید:**
  - `/account/addresses` (لیست) + `/account/addresses/new` +
    `/account/addresses/[id]/edit` — فرم مشترک
    (`components/storefront/address-form.tsx`) از دو کامپوننت آماده
    و تأییدشده پروژه استفاده می‌کند: `ProvinceCitySelect` (بدون
    Input آزاد استان/شهر) و `NeshanMapPicker` (همان‌هایی که فرم
    آدرس سفارش در Dashboard استفاده می‌کند) — هیچ UI موازی برای
    همین قابلیت ساخته نشد.
  - `/account/bank-info` — فرم تک‌رکوردی، `PUT` Upsert.
  - صفحه `/account` به‌روز شد: ردیف «آدرس‌های من» با شمارش واقعی
    (`Address.countDocuments`) و ردیف «اطلاعات بانکی» با وضعیت واقعی
    («ثبت شده»/«هنوز ثبت نشده» بر اساس وجود رکورد) — بدون هیچ Badge
    ساختگی.

  تست‌های جدید: `validations/addresses.test.ts` (۷ تست)،
  `validations/bank-info.test.ts` (۵ تست). مجموع تست‌ها اکنون ۳۱۹.
  TypeScript/ESLint/Vitest/Build همه سبز.

  **باقی‌مانده عمدی:** بنر دعوت‌دوستان/Referral همچنان اضافه نشد —
  چنین سیستمی اصلاً در پروژه وجود ندارد و ساختن آن یک Task کاملاً
  جدا و بزرگ‌تر است. **[به‌روزرسانی: ساخته شد — نگاه کنید بخش «سیستم
  دعوت دوستان»]**

- ✅ **بازطراحی «آدرس‌های من» و «اطلاعات بانکی» طبق بازخورد بصری
  کارفرما** (دو رفرنس عکس از یک اپ دیگر) — با تأکید صریح ایشان که
  **کپی دقیق آن رفرنس‌ها نباشد**، بلکه ایده‌ها گرفته شود و طراحی
  «بهتر و جالب‌تر» و فرم‌ها «فانتزی‌تر (بدون زیاده‌روی)» شوند.

  **تغییر مدل آدرس (Breaking، عمدی):** `Address.title` (Input آزاد)
  حذف و با `addressType: "home" | "work" | "other"` +
  `customTitle` (فقط برای `"other"`) جایگزین شد. چون این فیلد همین
  امروز در همین Session اضافه شده بود و هنوز هیچ کاربر واقعی از آن
  استفاده نکرده، این یک Refactor زودهنگام است، نه شکستن داده
  Production — طبق قاعده «تغییر افزایشی در مدل‌های Production»، اگر
  این فیلد قبلاً واقعاً در تولید استفاده می‌شد، به‌جایش یک فیلد
  جدید کنار `title` اضافه می‌شد.
  - `lib/utils/address.ts` → `getAddressDisplayTitle()`: برچسب
    «خانه»/«محل کار» را از کد می‌سازد (نه از Database)، برای
    `"other"` همان `customTitle` را برمی‌گرداند.
  - `AddressForm`: بجای Input عنوان، سه دکمه انتخاب نوع (آیکون
    Home/Briefcase/MapPinned + رنگ‌بندی سبز/آبی/بنفش) — فقط برای
    «سایر» Input عنوان دلخواه باز می‌شود.
  - `AddressListItem`: بازطراحی کامل به‌شکل کارت با آیکون رنگی نوع
    آدرس، Badge «پیش‌فرض»، و یک ردیف اقدام مستقیم روی خود کارت
    (حذف/ویرایش/تعیین پیش‌فرض) — دیگر لازم نیست کاربر برای حذف یا
    پیش‌فرض‌کردن، وارد فرم ویرایش شود.

  **کارت اطلاعات بانکی:** `CustomerBankAccount` یک فیلد اختیاری
  `bankName` (رشته آزاد ساده) گرفت — عمداً ارجاع به مدل `Bank`ِ
  داشبورد نشد چون آن Endpoint (`GET /api/v1/banks`) پشت Permission
  ادمین (`BANKS_READ`) است و برای مشتری Storefront در دسترس نیست؛
  ساختن نسخه عمومی از آن فقط برای نمایش نام بانک روی یک کارت،
  بزرگ‌تر از حد این قابلیت بود.
  - `DELETE /api/v1/account/bank-info` اضافه شد (قبلاً فقط
    GET/PUT بود).
  - کامپوننت‌های جدید: `BankInfoCard` (نمایش گرادیانی با دکمه
    چشم برای نمایش/مخفی‌کردن شماره کامل + دکمه‌های کپی جدا برای
    کارت/شبا) و `BankInfoSection` (سوییچ بین نمای کارت و فرم —
    وقتی رکورد ذخیره‌شده وجود دارد نمای پیش‌فرض «کارت» است، فرم
    فقط با زدن «ویرایش» یا برای اولین‌بار باز می‌شود).

  تست‌ها به‌روزرسانی شدند: `addresses.test.ts` (۱۱ تست، شامل
  الزامی‌بودن `customTitle` برای `"other"`)، `bank-info.test.ts`
  (۶ تست). مجموع تست‌ها اکنون ۳۲۴. TypeScript/ESLint/Vitest/Build
  همه سبز.

- ✅ **صفحه «کیف پول من» Storefront کامل شد** — کارفرما ۴ نوع
  تراکنش خواست: شارژ، درخواست تسویه، پرداخت با کیف پول، پرداخت
  ترکیبی (کیف پول + درگاه). بررسی کد نشان داد Backend هر ۴ مورد از
  قبل کامل وجود داشت (فقط UI مصرف‌کننده آن نبود):
  - شارژ: `WalletTopup` + `POST /api/v1/wallet/topup` (زرین‌پال) —
    از قبل ساخته شده بود، حتی صفحه نتیجه
    (`/wallet/topup/result`) هم از قبل وجود داشت.
  - درخواست تسویه: `WithdrawalRequest` + `POST /api/v1/wallet/withdrawals`
    — از قبل ساخته شده بود.
  - پرداخت با کیف پول/ترکیبی: `Payment.walletAmount` +
    `initiateOrderPayment({ useWallet })` در
    `lib/payment/initiate-order-payment.ts` — منطق کامل (تا سقف
    موجودی کسر می‌شود، مابقی به زرین‌پال می‌رود، اگر درگاه رد کند
    سهم کیف پول خودکار برمی‌گردد) از قبل پیاده‌سازی شده بود، اما
    فقط از داشبورد (`PAYMENTS_MANAGE`) قابل استفاده بود، چون
    Storefront هنوز Cart/Checkout ندارد.

  **مهم — چرا این دو نوع صفحه مستقل نگرفتند:** «پرداخت با کیف پول»
  و «پرداخت ترکیبی» رفتار لحظه Checkout یک سفارش‌اند، نه یک اقدام
  مستقل در صفحه کیف پول. چون Storefront هنوز صفحه Cart/Checkout
  ندارد (فقط API آن‌ها ساخته شده — `api/v1/cart`,
  `api/v1/checkout`)، امروز هیچ نقطه ورودی برای شروع این دو از
  Storefront وجود ندارد. به‌جایش، تاریخچه تراکنش‌های کیف پول
  (`/account/wallet`) از هم‌اکنون آماده نمایش صحیح آن‌هاست؛ همین‌که
  Checkout ساخته شود، بدون تغییر در این صفحه، تراکنش‌های مرتبط
  به‌عنوان «پرداخت سفارش» نمایش داده خواهند شد.

  **فایل‌های جدید:**
  - `lib/utils/wallet-transactions.ts` — `classifyWalletTransaction()`:
    تابع خالص که متن `reason` هر `WalletTransaction` را به یکی از ۴
    دسته (`topup`/`withdrawal`/`order_payment`/`manual_adjustment`)
    نگاشت می‌کند؛ چون «پرداخت با کیف پول» و «پرداخت ترکیبی» از منظر
    خود دفتر کیف پول یک نوع کسر یکسان‌اند (تفاوتشان در رکورد
    `Payment` سفارش است، نه در کیف پول)، هر دو زیر یک دسته
    `order_payment` قرار می‌گیرند — توضیح کامل داخل همان فایل.
    **این تابع به متن دقیق Reason در سه فایل دیگر وابسته است** —
    اگر آن متن‌ها عوض شوند، تست‌های همین فایل باید هم‌زمان
    به‌روزرسانی شوند.
  - `/account/wallet` — موجودی (کارت گرادیانی سبز)، دو دکمه اقدام
    (شارژ/درخواست تسویه)، و تاریخچه کامل تراکنش‌ها با آیکون/رنگ هر
    دسته.
  - `/account/wallet/topup` — انتخاب سریع مبلغ + مبلغ دلخواه،
    Redirect کامل مرورگر به `paymentUrl` زرین‌پال.
  - `/account/wallet/withdraw` — با اطلاعات بانکی ذخیره‌شده
    (`CustomerBankAccount`) پیش‌پر می‌شود.
  - `WalletTransactionRow` — ردیف تاریخچه با آیکون/رنگ/علامت
    (+/−) بر اساس `classifyWalletTransaction`.

  **تصحیح دو توضیح قدیمی/نادرست در کد:** کامنت بالای
  `adjustWalletBalance` در `wallet-service.ts` می‌گفت «بدون درگاه
  پرداخت» — که از وقتی `WalletTopup`/`initiateOrderPayment` اضافه
  شدند دیگر درست نبود؛ اصلاح شد.

  صفحه `/account` هم به‌روز شد: دو ردیف «کیف پول من» +
  «تراکنش‌ها و بازگشت وجه» در یک ردیف ادغام شدند (چون
  `/account/wallet` خودش تاریخچه کامل و درخواست تسویه را نشان
  می‌دهد) و Badge درخواست‌های تسویه در انتظار به همان یک ردیف منتقل
  شد.

  تست جدید: `wallet-transactions.test.ts` (۶ تست، شامل متن دقیق هر
  Reason واقعی از کد). مجموع تست‌ها اکنون ۳۳۰. TypeScript/ESLint/
  Vitest/Build همه سبز.

- ✅ **درخواست تسویه دیگر مقصد واریز را از کاربر نمی‌پرسد** — طبق
  درخواست صریح کارفرما: تنها مقصد مجاز همان «اطلاعات بانکی»
  ذخیره‌شده (`CustomerBankAccount`) است.
  - `createWithdrawalRequestSchema` از `{amount, ownerName,
    cardNumber, iban}` به فقط `{amount}` ساده شد.
  - `POST /api/v1/wallet/withdrawals`: پیش از هر کسر از کیف پول،
    `CustomerBankAccount` کاربر را می‌خواند؛ اگر رکوردی نباشد، با
    ۴۲۲ و پیام «ابتدا اطلاعات بانکی خود را ثبت کنید» رد می‌شود
    (کیف پول اصلاً دست نمی‌خورد).
  - `/account/wallet/withdraw`: اگر `CustomerBankAccount` نباشد،
    اصلاً فرم مبلغ نشان داده نمی‌شود — فقط یک پیام + لینک به
    `/account/bank-info`. اگر باشد، فرم فقط مبلغ می‌گیرد و مقصد
    (بانک/شماره ماسک‌شده/نام صاحب حساب) را فقط‌خواندنی نشان می‌دهد.

  تست‌های `wallet.test.ts` برای `createWithdrawalRequestSchema`
  با Schema ساده‌شده به‌روز شدند. TypeScript/ESLint/Vitest (۳۲۶
  تست)/Build همه سبز.

- ✅ **ویرایش اطلاعات کاربری اضافه شد** (`/account/edit-profile`) —
  دکمه ویرایش (مداد) روی کارت پروفایل بالای `/account` به آن لینک
  می‌دهد.
  - نام و نام‌خانوادگی: بدون OTP (شناسه امنیتی حساب نیست) —
    `PATCH /api/v1/account/profile`.
  - تغییر شماره موبایل: **حتماً با OTP** طبق درخواست صریح کارفرما —
    `POST /api/v1/account/phone/request-otp` سپس
    `POST /api/v1/account/phone/verify-otp`، دقیقاً همان زیرساخت
    OTP ورود (طول کد، Cooldown ارسال مجدد، سقف تلاش نادرست، سقف
    ساعتی — همه یکسان).
  - چک‌های اضافه مخصوص این دو Route (که در OTP ورود معنا ندارند):
    شماره جدید نباید همان شماره فعلی باشد؛ نباید قبلاً متعلق به
    کاربر دیگری باشد (هم قبل از ارسال OTP، هم دوباره لحظه Verify —
    چون بین این دو درخواست ممکن است شخص دیگری همان شماره را گرفته
    باشد؛ روی خطای Race واقعی هم با کد ۱۱۰۰۰ Mongo محافظت شده).
  - بعد از تغییر موفق شماره، چون `phoneNumber` داخل خود Session JWT
    است، یک Session تازه صادر و Cookie جایگزین می‌شود — وگرنه توکن
    قدیمی شماره قبلی را نگه می‌داشت.

  **Refactor همراه (بدون تغییر رفتار):** منطق صدور/مصرف OTP که قبلاً
  فقط داخل Routeهای ورود (`auth/otp/request`, `auth/otp/verify`)
  تکرار شده بود، به `lib/auth/otp-flow.ts` (`issueOtp`/`consumeOtp`)
  منتقل شد تا مسیر تغییر شماره هم بدون Duplicate Code از همان
  قوانین دقیق استفاده کند. هر دو Route قبلی هم به همین توابع مشترک
  بازنویسی شدند — پیام‌ها/کدهای وضعیت/رفتار دقیقاً همان قبلی مانده.

  تست جدید: `validations/account.test.ts` (۳ تست برای
  `updateProfileSchema`). مجموع تست‌ها اکنون ۳۲۹.
  TypeScript/ESLint/Vitest/Build همه سبز.

- ✅ **صفحه «سبد خرید» Storefront ساخته شد (`/cart`).** طبق دو
  تصویر رفرنس کارفرما (اپ میوه‌فروشی) اما با طراحی مختص این پروژه —
  کارفرما صراحتاً خواسته بود ظاهر «به‌مراتب زیباتر و حرفه‌ای‌تر» از
  رفرنس باشد، نه کپی آن.

  **تصمیم معماری مهم:** چون `POST /api/v1/checkout` از قبل کامل
  ساخته شده بود (آدرس + روش پرداخت + Cart در یک درخواست → سفارش)،
  این صفحه به‌جای دو صفحه مجزای «سبد خرید»/«تسویه‌حساب» (که بند ۶۹
  در بخش ۵ فهرست کرده بود)، دقیقاً هم‌الگوی رفرنس کارفرما **یک صفحه
  واحد** طراحی شد: آدرس تحویل + اقلام + کد تخفیف + روش پرداخت + ثبت
  نهایی، همه در `/cart`. اگر بعداً کارفرما دو صفحه مجزا بخواهد، این
  یک Rewrite کامل UI می‌خواهد (نه فقط افزودن یک صفحه) — تصمیم آگاهانه
  ثبت شده باشد.

  **روش پرداخت (تفاوت اصلی با رفرنس):** رفرنس کارفرما «پرداخت در
  محل» داشت؛ این پروژه به‌جایش دو گزینه دارد که هر دو در واقع همان
  `paymentMethod: "online"` سمت Backend‌اند، فقط با فلگ `useWallet`
  فرق می‌کنند (نگاه کنید `initiateOrderPayment` در بخش ۹/۱۳):
  - «پرداخت آنلاین» — کل مبلغ از درگاه زرین‌پال.
  - «پرداخت ترکیبی (کیف پول + آنلاین)» — تا سقف موجودی واقعی کیف
    پول کاربر کسر می‌شود، باقیمانده به درگاه می‌رود؛ اگر کل مبلغ را
    کیف پول پوشش دهد، اصلاً به درگاه نیازی نیست (`paidFromWallet`).
  - گزینه `cash` (پرداخت در محل) و روش `split`/بیعانه (که به یک
    درصد تأییدشده توسط ادمین نیاز دارد) **عمداً در این صفحه
    Self-Service ساخته نشدند** — تصمیم معماری‌ای که این Task حل
    نکرد؛ اگر لازم شد، یک تصمیم/Task جداست.

  **هزینه ارسال:** روش و مبلغ از `cart.shipping` پاسخ سرور می‌آید (FIX-004، بخش ۲).

  **آدرس تحویل:** آدرس پیش‌فرض کاربر (از همان `Address` که در
  `/account/addresses` مدیریت می‌شود) مستقیم در Server Component
  صفحه خوانده و نمایش داده می‌شود؛ لینک «تغییر» به همان صفحه
  می‌رود (یک Selector اختصاصی داخل خود Cart ساخته نشد — Scope این
  Task نبود). اگر کاربر هیچ آدرسی نداشته باشد، دکمه «افزودن آدرس
  تحویل» به‌جای کارت آدرس نشان داده می‌شود و دکمه ثبت سفارش غیرفعال
  می‌ماند.

  **رفتار بعد از ثبت سفارش:**
  - اگر `payment.paymentUrl` برگردد → Redirect کامل مرورگر به
    زرین‌پال (دقیقاً مثل `/account/wallet/topup`).
  - اگر `payment.paidFromWallet` باشد (کل مبلغ از کیف پول پوشش داده
    شد) → Redirect به همان صفحه عمومی موجود `/payment/result` با
    `status=success` — صفحه مستقل موفقیت سفارش تازه ساخته نشد، چون
    این صفحه از قبل دقیقاً همین نقش را برای Callback زرین‌پال هم
    ایفا می‌کند (بدون Duplicate).
  - اگر سفارش ثبت شد ولی شروع پرداخت خطا داد (`paymentError`) →
    پیام Inline در همان صفحه Cart (که حالا خالی نشان داده می‌شود،
    چون Backend سبد را در هر دو حالت پاک می‌کند) — صفحه «سفارش‌های
    من» هنوز ساخته نشده (بند ۶۹) تا کاربر بعداً از آن‌جا پیگیری کند.

  **فایل‌های جدید:**
  - `src/app/(storefront)/cart/page.tsx` — Server Component: Auth
    Guard + خواندن مستقیم Cart/آدرس پیش‌فرض/موجودی کیف پول از DB
    (نه Fetch به API خودش، هم‌الگوی Hero Slider/صفحه کیف پول).
  - `src/components/storefront/cart-page-client.tsx` — تعامل کامل:
    تغییر تعداد (`PATCH /api/v1/cart/items/:itemId`)، حذف
    (`DELETE`)، اعمال/حذف کد تخفیف (`POST`/`DELETE
    /api/v1/cart/coupon`)، انتخاب روش پرداخت، ثبت نهایی
    (`POST /api/v1/checkout`).
  - `src/components/storefront/cart-item-row.tsx` — ردیف هر Item
    (تصویر/عنوان/واحد/Stepper تعداد/قیمت با تخفیف واقعی/وضعیت «در
    دسترس نیست» مستقیم از `isAvailable`/`unavailableReason`).
  - `src/lib/cart/wallet-split-preview.ts` (+ تست) — تابع خالص
    پیش‌نمایش تقسیم مبلغ بین کیف پول/درگاه در UI؛ محاسبه واقعی/نهایی
    همیشه دوباره در `initiateOrderPayment` انجام می‌شود، این تابع
    فقط برای نمایش عدد قبل از ثبت سفارش است.
  - `storefront-chrome.tsx`: مسیر `/cart` به
    `HIDDEN_BOTTOM_BAR_PREFIXES` اضافه شد — صفحه Cart نوار پایین
    چسبان اختصاصی خودش («ثبت نهایی سفارش») را دارد، هم‌الگوی صفحه
    محصول.

  **باقی‌مانده برای بعد (عمداً در این Task انجام نشد):** بج تعداد
  سبد خرید در `MobileBottomBar` سراسری هنوز همیشه `۰` نمایش داده
  می‌شود (نگاه کنید بخش ۲ Phase 1) — حالا که Cart واقعی/صفحه‌اش
  ساخته شده، وصل‌کردن این بج به تعداد واقعی یک قدم طبیعی بعدی است،
  اما چون به یک تصمیم زیرساختی (خواندن Cart Count در کجای Layout)
  نیاز دارد، این Task آن را تغییر نداد.

  تست جدید: `wallet-split-preview.test.ts` (۵ تست). مجموع تست‌ها
  اکنون ۴۵۰. TypeScript/ESLint/Vitest/Build همه سبز.

- ✅ **باگ Production دوباره گزارش‌شد — همان علامت («This page
  couldn't load / A server error occurred»)، دوباره درست روی صفحه
  جزئیات محصول، بعد از Deploy بالا.** این علامت قبلاً یک‌بار (بند
  Race شرط ایندکس Text، بالاتر) رفع اعلام شده بود؛ چون دوباره اتفاق
  افتاد، آن تشخیص یا کامل نبود یا علت واقعی این‌بار چیز دیگری بود —
  بدون دسترسی به Log واقعی Vercel/دیجست خطا، علت دقیق قطعی نیست، اما
  با بازبینی کامل `getProductDetailBySlug` دو ضعف واقعی (نه فرضی) پیدا
  و رفع شد که هرکدام به‌تنهایی می‌توانند دقیقاً همین رفتار (کرش کل
  صفحه فقط برای یک محصول خاص، نه همه محصولات) را توضیح دهند:

  - `product.images.map(...)`, `product.variants.map(...)`,
    `variant.attributes.map(...)`, `product.technicalSpecifications.map(...)`
    و ورودی `pickRepresentativeVariant(product.variants)` همه بدون
    محافظت در برابر `undefined` بودند — اگر سند یک محصول خاص در DB
    (مثلاً از قبل از افزودن یک فیلد، یا ویرایش دستی) یکی از این
    آرایه‌ها را نداشته باشد، `.map`/`.length` روی `undefined` بلافاصله
    Exception پرتاب می‌کند و کل Render صفحه (نه فقط یک بخش) از کار
    می‌افتد. رفع شد: همه‌جا با `?? []` محافظت شدند.
  - **شکاف مهم‌تر و سیستمی‌تر:** کل گروه Route با پرانتز
    `(storefront)` اصلاً هیچ `error.tsx`ای نداشت (برخلاف
    `(dashboard)` که چند صفحه‌اش دارد) — یعنی *هر* خطای رفع‌نشده در
    *هر* صفحه Storefront (نه فقط صفحه محصول) مستقیم به صفحه خام
    عمومی مرورگر می‌رسید، نه یک صفحه هم‌ساختار با طراحی سایت با دکمه
    «تلاش دوباره». `src/app/(storefront)/error.tsx` اضافه شد —
    Client Component با `console.error` (برای دیدن دیجست بعدی در Log
    واقعی) + دکمه Retry، هم‌الگو با `(dashboard)/dashboard/error.tsx`
    اما با ظاهر/توکن‌های Storefront. این خودِ علت ریشه‌ای احتمالی
    باقیمانده (اگر باشد) را برطرف نمی‌کند، فقط از این پس به‌جای
    کرش خام، یک صفحه Retry آشنا نشان می‌دهد و خطا را Log می‌کند.

  فایل تغییریافته (این دور): `get-product-detail.ts`. فایل جدید:
  `(storefront)/error.tsx`.

- ✅ **علت واقعی همان باگ بالا پیدا شد (کارفرما Log واقعی Production
  را فرستاد) — تشخیص قبلی (Array بدون Guard) درست بود اما ناقص؛
  علت اصلی چیز دیگری بود:**

  ```
  MissingSchemaError: Schema hasn't been registered for model "Brand".
  Use mongoose.model(name, schema)
  ```

  **علت ریشه‌ای واقعی:** `getProductDetailBySlug` روی `Product`
  یک `.populate({ path: "brand" })` اجرا می‌کند، اما خودِ فایل
  `get-product-detail.ts` (و هیچ‌کدام از Importهای آن — فقط
  `Product` و `homepage-products.ts`) هیچ‌جا مدل `Brand` را Import
  نمی‌کنند. `homepage-products.ts` به‌طور تصادفی `Category`/`Color`
  را (برای کار خودش) Import می‌کند، پس آن دو Populate همیشه کار
  می‌کردند، اما `Brand` هیچ‌جای زنجیره Import همین صفحه ثبت
  نمی‌شد. چون هر صفحه App Router عملاً Bundle جدای خودش را دارد،
  روی هر Cold Start سرورلس که این Bundle مدل Brand را از یک
  Route دیگر (مثلاً صفحه اصلی، که Brand را مستقیم Import می‌کند)
  به ارث نبرده باشد، `mongoose.model("Brand")` هرگز صدا زده
  نشده و Populate با همین خطا رد می‌شود — دقیقاً به همین دلیل رفتار
  «گاهی کار می‌کند، گاهی نه» را داشت (به این‌که کدام Route قبلاً
  همان Instance سرورلس را گرم کرده بود بستگی داشت).

  **رفع:** یک `import "@/models/Brand";` (فقط برای Side Effect
  ثبت مدل، بدون استفاده مستقیم) به `get-product-detail.ts` اضافه
  شد. همه Populate های دیگر Storefront (`get-referral-summary.ts` →
  `invitee`/`User`، `homepage-products.ts` → `productId`/`Product`)
  به‌صورت مشابه بررسی و امن تأیید شدند (`User` همیشه از طریق
  `getCurrentUser` در همان صفحه ثبت می‌شود).

  **بازطراحی صفحات خطا (طبق بازخورد صریح کارفرما — نسخه اول
  `error.tsx` «متناسب و زیبا» با ظاهر سایت نبود):**
  - `(storefront)/error.tsx`: آیکون قرمز/خاکستری ژنریک با یک دایره
    گرادیانی نرم با توکن‌های خودِ سایت (`--sf-accent-soft` →
    سفید) جایگزین شد؛ یک دکمه دومِ «بازگشت به فروشگاه» هم اضافه شد.
  - `(storefront)/not-found.tsx` (فایل جدید — قبلاً کل این گروه
    ۴۰۴ اختصاصی نداشت، پس `notFound()` به صفحه پیش‌فرض خنثای
    Next.js می‌رسید): هم‌ساختار با `error.tsx` بالا.

  فایل‌های این دور: `get-product-detail.ts` (Import جدید)،
  `(storefront)/error.tsx` (بازطراحی)، `(storefront)/not-found.tsx`
  (جدید). تست خاصی نیاز نداشت (Import صرفاً Side-Effect، UI صرف).
  TypeScript/ESLint/Vitest (۴۵۰ تست، بدون تغییر)/Build همه سبز.

- ✅ **صفحه کامل `/favorites`** — قبلاً فقط دکمه قلب Toggle روی صفحه
  محصول کار می‌کرد (بند «In Progress» قبلی)؛ حالا خودِ لیست هم ساخته
  شد. بدون API جدید — `page.tsx` (Server Component) مستقیم از DB
  می‌خواند، هم‌الگو با `homepage-products.ts`؛ حذف هر آیتم از همان
  `POST /api/v1/favorites/toggle` موجود استفاده می‌کند (چون Favorite
  یک ردیف یکتا به‌ازای `user`+`product` است، Toggle روی آیتمی که
  حتماً موجود است، همیشه همان را حذف می‌کند).
  - `src/lib/storefront/get-favorite-products.ts`:
    `getFavoriteProductCards()` (جدیدترین علاقه‌مندی اول، بر اساس
    `createdAt` خودِ `Favorite` نه محصول؛ Pagination با
    `skip`/`limit` روی `Favorite`، نه روی نتیجه فیلترشده — پس اگر
    محصولی بعداً حذف/غیرفعال شده باشد، همان‌جا بی‌صدا از خروجی
    می‌افتد، حتی اگر یعنی یک صفحه کمتر از `FAVORITES_PAGE_SIZE`
    آیتم نشان دهد) با استفاده مجدد از `buildColorsMap`/
    `toDisplayableCards`/`isDisplayable`/`PRODUCT_CARD_FIELDS`
    (بدون Duplicate با `homepage-products.ts`) + `parseFavoritesPage`
    (تابع خالص Parse شماره صفحه، تست‌شده).
  - `src/components/storefront/favorite-product-card.tsx`: کارت
    Grid مخصوص این صفحه (عمداً از `ProductCard` مشترک Carousel جدا،
    چون آن یکی عرض ثابت/`shrink-0` دارد و برای Grid مناسب نیست) —
    همان `ProductCardData`/فرمت قیمت، با دکمه قلب گوشهٔ کارت برای حذف
    (Optimistic).
  - `src/components/storefront/favorites-grid.tsx`: نگه‌داری State
    محلی لیست برای حذف بدون Reload کامل صفحه + حالت خالی (آیکون قلب
    + دکمه «مشاهده محصولات»).
  - `src/app/(storefront)/favorites/page.tsx` (جایگزین Placeholder
    قدیمی) + `loading.tsx` (Skeleton هم‌ساختار Grid واقعی) —
    (مهمان از FIX-020 فهرست دستگاهش را می‌بیند، بخش ۲)، هم‌الگو با
    `/account/addresses`؛ صفحه‌بندی ساده با Query Param `?page=`
    (بدون نیاز به State Library، چون تغییر صفحه یک ناوبری واقعی
    است). لینک Bottom Nav به `/favorites` از قبل وجود داشت (Phase
    ۱)، نیازی به تغییر نداشت.
  - تست جدید: `get-favorite-products.test.ts` (۷ تست
    `parseFavoritesPage`؛ بدون DB Test، طبق قانون پروژه). TypeScript
    ✅، ESLint ✅، Vitest (۴۵۷ تست، ۷ تست جدید) ✅، Build ✅.

  **بازطراحی به کارت افقی (به درخواست صریح کارفرما بلافاصله بعد از
  تأیید اول):** کارت‌های عمودی Grid کنار گذاشته شد؛ حالا هر آیتم یک
  ردیف افقی تمام‌عرض است، هم‌الگو با `CartItemRow` (عکس/عنوان راست،
  قیمت چپ)، به‌علاوه جزئیات بیشتر که کارفرما خواسته بود:
  - عکس از `aspect-[3/4]` Grid قبلی به یک مربع ثابت `size-24`
    (۹۶px) تغییر کرد — کمی بزرگ‌تر از عکس مشابه در `CartItemRow`
    (`size-20`/۸۰px).
  - نقطه‌های رنگ (اگر محصول چند رنگ دارد) زیر عنوان اضافه شد.
  - **تخفیف شگفت‌انگیز واقعی:** قبلاً `get-favorite-products.ts`
    فقط از Variant «نماینده» + تخفیف عادی استفاده می‌کرد؛ حالا برای
    هر محصول ابتدا بررسی می‌شود آیا یک `AmazingOffer` فعال (`isActive`
    + در بازه `startAt`/`endAt`) دارد یا نه — اگر دارد، دقیقاً همان
    Variant/قیمت آن Offer (`computeAmazingOfferPrice`) استفاده
    می‌شود و برچسب «پیشنهاد شگفت‌انگیز» (رنگ `--sf-cherry`) نمایش
    داده می‌شود؛ در غیر این صورت مثل قبل Variant نماینده + تخفیف
    عادی. تابع `toProductCard` در `homepage-products.ts` برای همین
    منظور `export` شد (به‌جای بازنویسی همان منطق) — منطق کاملاً
    هم‌الگو با `getAmazingOfferProductCards` همان فایل، بدون
    Duplicate.
  - `favorites-grid.tsx`: چیدمان از CSS Grid ۲/۳/۴ ستونی به یک
    ستون عمودی (`flex flex-col`, `max-w-xl` در صفحه پهن) تغییر کرد
    چون کارت‌های افقی جدید تمام‌عرض هستند.
  - `loading.tsx` هم متناسب با ساختار افقی جدید بازطراحی شد.
  - فایل‌های تغییریافته: `homepage-products.ts` (فقط یک `export`
    اضافه)، `get-favorite-products.ts`، `favorite-product-card.tsx`
    (بازنویسی کامل)، `favorites-grid.tsx`، `favorites/loading.tsx`.
    بدون تغییر در `page.tsx`، مدل‌ها، یا هیچ API.
    TypeScript ✅، ESLint ✅، Vitest (۴۵۷ تست، بدون تغییر)، Build ✅.

- ✅ **صفحه کامل `/orders`** — لینک «سفارش‌های من» در `/account`
  از قبل به این آدرس اشاره می‌کرد (بدون صفحه مقصد، طبق همان الگوی
  مستندشده برای `/account/coupons`). حالا صفحه واقعی ساخته شد.
  کارفرما دو اسکرین‌شات از یک اپ فروشگاه میوه به‌عنوان رفرنس فرستاد
  (لیست سفارش‌ها + یک سفارش لغوشده با جزئیات بازگشت وجه) با تأکید
  صریح که طراحی باید حرفه‌ای‌تر و متناسب فرش باشد، نه کپی — پس فقط
  ایده کلی (تب فیلتر وضعیت، کارت خلاصه هر سفارش) گرفته شد، نه ظاهر.
  - `src/lib/utils/pagination.ts`: تابع خالص `parsePageParam`
    استخراج شد از `get-favorite-products.ts` (که تا الان
    `parseFavoritesPage` را Inline داشت) تا هم `/favorites` و هم
    `/orders` از یک منطق مشترک صفحه‌بندی استفاده کنند، بدون
    Duplicate. `parseFavoritesPage` هنوز با همان امضا صادر می‌شود
    (فقط داخلش این تابع مشترک را صدا می‌زند)، پس چیزی در
    `/favorites` نشکسته.
  - `src/lib/storefront/get-user-orders.ts`: `getUserOrders()`
    (Pagination با `skip`/`limit` روی خودِ `Order`، ۱۰ آیتم هر
    صفحه) + `ORDER_STATUS_GROUPS` (نگاشت ۸ Status واقعی پروژه به
    همان ۴ تب رفرنس: «در حال انجام» = `pending` تا `shipped`،
    «لغوشده» = هم `cancelled` هم `returned` چون رفرنس فقط یک تب
    منفی داشت) + `buildOrderItemsSummary` (تابع خالص Format متن
    «عنوان اولین قلم + N کالای دیگر»، تست‌شده). بدون API جدید —
    مثل `/favorites`، مستقیم از DB می‌خواند.
  - `src/components/storefront/order-status-badge.tsx`
    (`StorefrontOrderStatusBadge`): Badge وضعیت مخصوص Storefront،
    جدا از `components/orders/order-status-badge.tsx` که با وجود
    اسم پوشه فقط داخل Dashboard مصرف می‌شود (پالت Indigo)؛ فقط متن
    فارسی وضعیت‌ها (`orderStatusLabels`) از همان فایل Import شد تا
    برچسب‌ها یک‌جا بمانند.
  - `src/components/storefront/order-status-tabs.tsx`: ۴ تب
    (همه/در حال انجام/تحویل‌شده/لغوشده) به‌صورت Link ساده به
    `?status=`، بدون Client Component/State — تغییر تب یک ناوبری
    واقعی است.
  - `src/components/storefront/order-card.tsx`: کارت هر سفارش —
    عمداً کپی رفرنس (کارت گرادیانی سبز/قرمز) نیست؛ هم‌خانواده با
    `AccountNavRow`/`WalletTransactionRow` (آیکون در دایره رنگی +
    عنوان/جزئیات + مبلغ). کل کارت `Link` به `/orders/[id]` است —
    آن صفحه هنوز ساخته نشده، دقیقاً هم‌الگو با تصمیم مستندشده در
    `/account/page.tsx` برای لینک‌های ماژول بعدی.
  - `src/app/(storefront)/orders/page.tsx` + `loading.tsx` —
    `redirect(\"/login?redirect=/orders\")` برای مهمان، صفحه‌بندی
    ساده با `?page=` (هم‌الگو با `/favorites`).
  - `account/page.tsx`: فقط یک کامنت (JSDoc) اصلاح شد — دیگر
    نمی‌گوید `/orders` صفحه ندارد. رفتار/UI آن صفحه دست‌نخورده ماند.
  - تست جدید: `pagination.test.ts` (۷ تست) + `get-user-orders.test.ts`
    (۴ تست `buildOrderItemsSummary`). TypeScript ✅، ESLint ✅،
    Vitest (۴۶۸ تست، ۱۱ تست جدید) ✅، Build ✅.
  **صفحه جزئیات سفارش `/orders/[id]` — بلافاصله بعد از تأیید همین
  Session اضافه شد** (کارفرما با لینک نمونه یک سفارش واقعی خواست):
  - `src/lib/storefront/get-order-detail.ts`:
    `getOrderDetailForCustomer(orderId, userId)` — با
    `mongoose.isValidObjectId` معتبرسنجی می‌شود، فقط اگر
    `order.customer` واقعاً همان کاربر باشد چیزی برمی‌گرداند (در غیر
    این صورت `null` → صفحه `notFound()` صدا می‌زند؛ ۴۰۴ نه ۴۰۳، تا
    وجود سفارشِ کاربر دیگر هم لو نرود). فیلد `changedBy` هر ردیف
    `statusHistory` و فیلد کلی `order.notes` عمداً Select/برگردانده
    نمی‌شوند — نام کارمند و یادداشت داخلی ادمین اطلاعاتی نیستند که
    باید به مشتری نشان داده شوند؛ فقط یادداشتِ خودِ هر تغییر وضعیت
    (که معمولاً برای توضیح یک استثنا مثل لغو نوشته می‌شود) نمایش
    داده می‌شود. + `formatOrderDiscountLabel` (تابع خالص، همان
    الفاظ Dashboard: «تخفیف کد X» / «پاداش پرداخت آنلاین/ترکیبی»،
    تست‌شده).
  - **رفوند کیف پول/کد پیگیری بانکی رفرنس کارفرما عمداً پیاده
    نشد** — این پروژه اصلاً چنین فیلدهایی ندارد (`Order` مدل هیچ
    فیلد Refund ندارد؛ لغو سفارش طبق
    `api/v1/orders/[id]/status/route.ts` فقط موجودی را برمی‌گرداند،
    نه پولی را). به‌جایش بنر وضعیت از یادداشت واقعی همان تغییر
    وضعیت (اگر ادمین نوشته باشد) یا یک توضیح پیش‌فرض مناسب همان
    وضعیت استفاده می‌کند — بدون اطلاعات ساختگی.
  - `src/components/storefront/order-status-banner.tsx`: بنر رنگی
    بالای صفحه (سبز/قرمز/آبی/کهربایی بر اساس وضعیت) + همان توضیح.
  - صفحه شامل ۴ کارت: بنر وضعیت، اطلاعات سفارش (تاریخ/آدرس تحویل/
    روش پرداخت)، کالاها (هر قلم با رنگ/ویژگی/تعداد/قیمت + ریز
    قیمت: جمع اقلام/تخفیف/ارسال/مبلغ کل، و برای سفارش «ترکیبی»
    سهم درگاه/کیف پول جدا)، و تاریخچه وضعیت (Timeline).
  - تاریخ/زمان همه‌جا فقط **تاریخ** نشان داده می‌شود (بدون ساعت) —
    عمداً، چون `formatJalali` موجود پروژه Time-Safe است (روی UTC
    Anchor می‌شود) ولی نسخه ساعت‌دار (`isoToJalaliDateTime`) از
    ساعت *محلی همان Runtime* می‌خواند؛ چون این صفحه یک Server
    Component است (نه مرورگر کاربر)، نمایش ساعت آن می‌توانست با
    منطقه زمانی سرور (احتمالاً UTC) به‌جای ساعت ایران اشتباه باشد —
    پس برای درستی، فقط تاریخ نشان داده شد (هم‌الگو با
    `WalletTransactionRow` که از قبل همین تصمیم را داشت).
  - «سفارش مجدد» رفرنس عمداً اضافه نشد — یک قابلیت جدا (بررسی
    موجودی/فعال بودن هر Variant و افزودن به سبد) است، نه بخشی از
    خودِ «نمایش جزئیات»؛ می‌تواند ماژول بعدی باشد.
  - تست جدید: `get-order-detail.test.ts` (۳ تست
    `formatOrderDiscountLabel`). TypeScript ✅، ESLint ✅، Vitest
    (۴۷۱ تست، ۳ تست جدید) ✅، Build ✅ (`/orders/[id]` در خروجی
    Build دیده می‌شود).

  **بازطراحی کارت «کالاها» (به درخواست صریح کارفرما بلافاصله بعد از
  تأیید اول):**
  - ویژگی‌های فنی Variant (`attributes`: «شانه: ۱۲۰۰» و مانند آن)
    کاملاً از این صفحه حذف شد — دیگر نه Select می‌شود نه در نوع
    `OrderDetailItem` وجود دارد. این اطلاعات همچنان کامل داخل
    Dashboard (`order-detail-card.tsx`) هست؛ فقط از دید مشتری
    برداشته شد.
  - هر قلم حالا تصویر کوچک محصول (`size-14`) + لینک واقعی به
    `/products/[slug]` دارد (هم روی عکس هم روی عنوان). این دو داده
    (تصویر/Slug) روی خودِ سفارش ذخیره نمی‌شوند (Snapshot سفارش هیچ
    عکسی ندارد)، پس `getOrderDetailForCustomer` حالا با یک Query
    اضافه (`Product.find` روی `productId`های سفارش، فقط
    `status: "published"`) آن‌ها را زنده می‌خواند.
  - **محصول حذف‌شده/غیرفعال‌شده:** اگر محصولی دیگر `published` نباشد
    (حذف کامل یا هر تغییر وضعیت دیگر)، Query بالا آن قلم را برنمی‌گرداند
    → `item.product` می‌شود `null`. صفحه در این حالت لینک نمی‌دهد
    (وگرنه مستقیم به ۴۰۴ صفحه محصول می‌رفت)، به‌جایش یک جعبه خاکستری
    با آیکون «بدون تصویر» + برچسب «دیگر در فروشگاه موجود نیست» نشان
    می‌دهد؛ عنوان/رنگ/تعداد/قیمت (که همه از Snapshot خودِ سفارش‌اند،
    نه از محصول زنده) دقیقاً مثل قبل درست باقی می‌مانند.
  - رنگ حالا به‌صورت یک دیسک رنگی + اسم نشان داده می‌شود، نه فقط
    متن. `Order` مدل فقط اسم رنگ (`colorName`) را Snapshot می‌گیرد،
    نه کد Hex؛ چون مجموعه `Color` یک نام سراسری یکتا دارد
    (`models/Color.ts`)، کد از همان‌جا با تطبیق نام پیدا می‌شود —
    این روش حتی اگر محصول/Variant اصلی حذف شده باشد هم کار می‌کند
    (چون به محصول وابسته نیست، فقط به نام رنگ).
  - `src/components/storefront/order-detail-item-row.tsx`: کامپوننت
    جدید برای همین ردیف (قبلاً JSX این ردیف مستقیم داخل `page.tsx`
    بود، با رشد منطق Fallback/لینک به یک Component مستقل منتقل شد).
  - فاصله‌ها/اندازه فونت کل صفحه یک درجه شیک‌تر شد: Padding کارت‌ها
    از `p-4` به `p-5`، عنوان هر کارت از `text-xs` به `text-sm`،
    فاصله بین کارت‌ها از `space-y-4` به `space-y-5`.
  - فایل‌های تغییریافته: `get-order-detail.ts`،
    `order-detail-item-row.tsx` (جدید)، `orders/[id]/page.tsx`.
    بدون تغییر در مدل‌ها/API. TypeScript ✅، ESLint ✅، Vitest
    (۴۷۱ تست، بدون تغییر) ✅، Build ✅.

  **اصلاح چیدمان «اطلاعات سفارش» و «کالاها» (فیدبک روی خودِ محیط
  Production، سفارش #۱۰۰۰۲):** کارفرما گفت اطلاعات سفارش یک‌رنگ/
  تودرتو و نامرتب است، آدرس جالب نیست، و عنوان کالا بین عکس و قیمت
  Truncate می‌شد («فرش ۷۰۰ شانه طر...»).
  - **اطلاعات سفارش:** به‌جای سه ردیف هم‌رنگ/هم‌وزن (آیکون+جمله)،
    حالا تاریخ/روش پرداخت دو «آمار» کنار هم‌اند (آیکون در دایره
    خاکستری + برچسب کم‌رنگ بالای مقدار پررنگ — Component محلی
    `InfoStat`، فقط همین صفحه). آدرس از این دو جدا شد: یک زیر-بلوک
    مجزا با پس‌زمینه `bg-gray-50`، سرتیتر «آدرس تحویل» با آیکون
    رنگی، بعد نام+تلفن (پررنگ) در یک خط، آدرس کامل در خط بعد، کد
    پستی در خطی جداگانه کم‌رنگ‌تر — دیگر یک بلوک متن به‌هم‌چسبیده
    نیست.
  - **کالاها:** ریشه مشکل این بود که عنوان در همان ردیف افقیِ عکس و
    قیمت کل جا می‌گرفت، پس هرچه عنوان بلندتر، بیشتر Truncate
    می‌شد. الان قیمت کل از آن ردیف بیرون آمد: عنوان کاملاً Wrap
    می‌شود (بدون Truncate) در ستون کنار عکس، رنگ (اگر باشد) دقیقاً
    زیر عنوان، و یک ردیف پایینی جدا دارد «تعداد × قیمت واحد» سمت
    راست + «قیمت کل» سمت چپ — دقیقاً ترتیبی که کارفرما خواسته بود.
  - فایل‌های تغییریافته: `orders/[id]/page.tsx` (اطلاعات سفارش +
    `InfoStat` محلی)، `order-detail-item-row.tsx` (بازنویسی چیدمان).
    بدون تغییر در `get-order-detail.ts`/مدل‌ها/API — فقط چیدمان.
    TypeScript ✅، ESLint ✅، Vitest (۴۷۱ تست، بدون تغییر) ✅،
    Build ✅.

- ✅ **صفحه کامل `/account/coupons`** — کارت‌های کد تخفیف (FIX-010، بخش ۲).

- ✅ **حالت خالی مشترک (`EmptyState`) برای همه صفحات لیستی** — کارفرما
  از حالت خالی سبد خرید/علاقه‌مندی‌ها/سفارش‌ها/کدهای تخفیف ناراضی
  بود: آیکون کوچک خاکستری، بدون وسط‌چین واقعی روی صفحه (فقط
  `py-16`/`py-24`، که روی صفحه‌های بلند نتیجه‌اش نزدیک بالا بود، نه
  وسط صفحه).
  - `src/components/storefront/empty-state.tsx` (`EmptyState`):
    دقیقاً همان ترکیب بصری‌ای که قبلاً برای `(storefront)/not-found.tsx`
    طراحی/تأیید شده بود (دایره گرادیانی بزرگ + Ring + آیکون درشت‌تر)
    این‌جا هم به‌کار رفت — یک زبان بصری یکسان برای هر «این‌جا چیزی
    نیست»ی در کل Storefront، به‌جای بازطراحی هرکدام جدا. وسط‌چین
    واقعی با `flex min-h-[60vh] items-center justify-center` (کمی
    کمتر از `70vh` خودِ `not-found.tsx`، چون این صفحات یک
    `PageHeader` بالای خودشان هم دارند که آن صفحه ندارد). Component
    بدون Hook است، پس هم داخل صفحات Server (`/orders`،
    `/favorites`، `/account/coupons`) و هم داخل
    `cart-page-client.tsx` (Client Component) کار می‌کند.
  - چهار جای زیر جایگزین شدند، متن/آیکون/لینک هرکدام دست‌نخورده:
    `cart-page-client.tsx` (`ShoppingCart`)، `favorites-grid.tsx`
    (`Heart`)، `orders/page.tsx` (`Package`)،
    `account/coupons/page.tsx` (`Ticket`).
  - بدون تغییر در منطق/داده هیچ‌کدام — فقط چیدمان حالت خالی.
    TypeScript ✅، ESLint ✅، Vitest (۴۷۱ تست، بدون تغییر) ✅،
    Build ✅.

- ✅ **صفحه دسته‌بندی محصولات (`/categories` + `/categories/[slug]`)**
  — کاملاً هماهنگ با معماری موجود (Server Component مستقیم روی
  Model، دقیقاً هم‌الگو با Homepage؛ بدون API عمومی جدید).
  - `/categories`: لیست همه دسته‌بندی‌های سطح اول *فعال* (نه فقط
    `showOnHomepage`) — هرکدام یک `CategoryProductsSection` (همان
    Component صفحه اصلی، بدون Duplicate) با دکمه «بیشتر» به
    `/categories/{slug}`. `revalidate = 60` عیناً هم‌الگو با صفحه
    اصلی؛ Data Fetching با همان الگوی `try/catch` صفحه اصلی محافظت
    شده (وگرنه نبود DB در Build-Time کل صفحه را می‌شکست — دقیقاً
    همان چیزی که در این Task رخ داد و اصلاح شد).
  - `/categories/[slug]`: Breadcrumb (`BreadcrumbNav` جدید) +
    زیردسته‌ها (`SubcategoryTabs`، Link ساده بدون JS هم‌الگو با
    `OrderStatusTabs`) + فیلتر برند/ویژگی‌های Variant (پویا، از
    `Product.variants[].attributes` واقعی استخراج می‌شود، نه
    Hard-code) + بازه قیمت + جستجو (Debounce) + مرتب‌سازی + Grid
    دو‌ستونه (`ProductGridCard` — مستقل از `ProductCard` اسلایدر تا
    آن Component تأییدشده دست‌نخورده بماند) + Pagination
    (`CategoryPagination`، Wrapper نازک روی `Pagination` عمومی
    موجود). همه فیلترها با Query String URL Sync هستند (بدون
    Zustand/Redux، طبق محدودیت «State Library جدید نیاز به اجازه
    دارد»).
  - `getCategoryProducts`/`getCategoryFacets` در
    `src/lib/storefront/category-listing.ts`: یک Aggregation با
    `$facet` (نه N+1)، فیلتر ویژگی/قیمت با `$elemMatch` روی
    `variants`، مرتب‌سازی ارزان‌ترین/گران‌ترین با قیمت نهایی محاسبه‌
    شده (`$map`/`$min`، با احتساب هر دو نوع تخفیف).
  - Helperهای مشترک صفحه اصلی (`buildCategoryIdGroups`,
    `buildColorsMap`, `isDisplayable`, `toDisplayableCards`,
    `sortByPriority`, `PRODUCT_CARD_FIELDS`,
    `PRIORITY_OVER_FETCH_MULTIPLIER`) از `homepage-products.ts`
    Export و دوباره‌استفاده شدند (فقط `PRIORITY_OVER_FETCH_MULTIPLIER`
    قبلاً Export نبود، اضافه شد).
  - TypeScript ✅، ESLint ✅ (شامل رفع خودکار
    `react-hooks/set-state-in-effect` با الگوی رسمی React «تنظیم
    State هنگام تغییر Prop در زمان Render»)، Vitest (۴۷۹ تست، ۸ تست
    جدید Pure Function برای Parse فیلتر) ✅، Build ✅.
  - نگاه کنید بخش ۱۳ (Important Decisions Log) برای تصمیمات معماری
    (مسیر `/categories/all`، محدودیت فیلتر قیمت، عدم Drag-to-Dismiss
    در Drawer موبایل).

## Desktop Mobile-App Frame (فاز اخیر)

- ≥۱۰۲۴px: Storefront واقعی یک‌بار داخل قاب `28rem` رندر می‌شود (`DesktopAppFrame`، استایل `.sf-*` در globals.css). <۱۰۲۴px: بدون تغییر (`display: contents`).
- `@custom-variant tab` (۶۴۰–۱۰۲۳px). در Storefront فقط `tab:` مجاز است؛ `sm:`/`md:`/`lg:`/`xl:`/`2xl:` ممنوع (Guard: `breakpoint-guard.test.ts`). `--breakpoint-sm` سراسری و Dashboard دست‌نخورده.
- ساختار دو لایه: `.sf-frame` (transform، بلوک شامل‌کنندهٔ fixed) و `[data-sf-scroller]` (تنها Scroll Container). Overlay ها با `getOverlayRoot()` (`#sf-overlay-root` داخل قاب، وگرنه `body`) Portal می‌شوند.
- `scroll-container.ts` (جایگزین `window.scrollY/scrollTo/innerWidth`)، `scroll-lock.ts` (قاب را هم قفل می‌کند)، `use-frame-scroll.ts` + `scroll-memory.ts` (بازیابی Back/Forward/Refresh؛ ناوبری جدید = بالا).
- `CategoryFilterSidebar` حذف شد (فقط Drawer).
- Zoom مرورگر ≥۱۵۰٪ روی صفحه ۱۴۴۰px، عرض CSS را زیر ۱۰۲۴ می‌برد → حالت تبلت (طبق Breakpoint).

## 4. In Progress

**فعلاً در دست اجرا: Product Details Page (نگاه کنید بخش ۲ برای
جزئیات Phase ۱ — Top Bar + Gallery). توالی Homepage زیر (Phase 2 به
بعد) موقتاً متوقف است، Discard نشده — با دستور کارفرما ادامه
می‌یابد.**

**مدیریت مالی — Phase ۱ و Phase ۲ (Master Prompt — Financial
Management) تکمیل شدند.** سند اصلی فقط همین دو Phase را تعریف کرده
بود (پایان Phase ۲ در سند: «آیا تأیید می‌کنی وارد فاز بعدی مدیریت
مالی شوم؟») — فاز بعدی (هزینه‌ها/درآمدها/صندوق/تسویه‌حساب و...) هنوز
تعریف نشده و منتظر یک Master Prompt جدید یا تأیید صریح کارفرماست.

سند «بررسی تکمیل Backend/Dashboard و آماده‌سازی برای توسعه
Storefront» — **هر ۱۰ Phase آن کامل شد** (تا جایی که بدون یک
Checkout واقعی امکان‌پذیر بود؛ نگاه کنید Known Issues برای موارد
باقی‌مانده که به وجود یک Checkout واقعی وابسته‌اند).

**⚠️ به‌روزرسانی (تصمیم صریح کارفرما): کل کار Storefront UI مرحله ۱
حذف شد.** به دستور کارفرما، قبل از شروع واقعی توسعه Storefront، تمام
موارد زیر به‌طور کامل از پروژه حذف شدند:

- Route Group `(storefront)` (`layout.tsx` + `page.tsx` — Header +
  SearchBar)
- `src/components/storefront/` (StorefrontHeader, StorefrontSearchBar)
- `src/lib/storefront/product-summary.ts` و تست آن
  (`buildPublicProductSummary`)
- `src/lib/validations/storefront-products.ts` و تست آن
- چهار Route عمومی محصول Storefront: `GET /api/v1/products/latest`،
  `GET /api/v1/products/best-selling`، `GET
  /api/v1/products/best-discounts`، `GET /api/v1/products/amazing-offers`
  (این‌ها هم حذف شدند — کارفرما صریحاً تأیید کرد که API‌ها هم حذف
  شوند، نه فقط UI)
- Token های رنگی مستقل Storefront (`--sf-*` داخل کلاس `.storefront`
  در `src/app/globals.css`)

`src/app/page.tsx` (صفحه Placeholder «در حال ساخت») به حالت قبل از
شروع Storefront بازگردانده شد چون Route Group `(storefront)` که
جایگزینش کرده بود دیگر وجود ندارد.

**نتیجه:** Storefront از صفر و با معماری/تصمیمات جدید ساخته خواهد
شد. مرحله بعدی طبیعی: شروع واقعی توسعه صفحات Storefront (سند بررسی
Backend همچنان به‌عنوان پیش‌نیاز Backend معتبر است، اما پیاده‌سازی
UI مرحله ۱ آن Discard شد).

## 5. Planned (به ترتیب)

**Storefront — Homepage (طبق Master Workflow جدید کاربر، جایگزین
ترتیب قبلی این بخش؛ Sequential Workflow، یک ماژول در هر تأیید،
بدون تأیید صریح کاربر به ماژول بعدی نرو):**

- [x] Phase 1: Mobile Bottom Bar — انجام شد (نگاه کنید بخش ۲)
- [ ] Phase 2: Desktop Header
- [x] Phase 3: Hero Slider — انجام شد، دیگر Mock نیست؛ مدل واقعی
  `Banner` + مدیریت کامل در Dashboard → تنظیمات → اسلایدر (نگاه
  کنید بخش ۲)
- [x] Phase 4: Special Offers Carousel — انجام شد (نگاه کنید بخش ۲)
- [x] Phase 5: Latest Products Carousel — انجام شد (نگاه کنید بخش ۲)
- [ ] Phase 6: Most Discounted Products Carousel
- [x] Phase 7: Best Sellers Carousel — انجام شد، زودتر از Phase 6
  (طبق دستور صریح کارفرما؛ در صفحه اصلی قبل از «جدیدترین‌ها» می‌آید — نگاه کنید بخش ۲)
- [x] Phase 8: سایر بخش‌های موردنیاز Homepage — ردیف ویژگی‌ها +
  کارت «درباره ما» (داده واقعی از `getAboutUs()`) انجام شد — نگاه
  کنید بخش ۲
- [x] Phase 9: Footer + شبکه‌های اجتماعی — انجام شد، زودتر از Phase
  2/6/8 (طبق دستور صریح کارفرما؛ نگاه کنید بخش ۲). یادداشت قدیمی
  این خط («Settings جدید باید ساخته شود») دیگر درست نیست — بخش
  Settings → شبکه‌های اجتماعی از قبل در Dashboard کامل بود؛ Footer
  مستقیم همان را می‌خواند.
- [ ] بعد از صفحه اصلی: Products/Category/Product Detail/Search/
  Login-OTP/Account/Orders/Address (بند ۶۹)
- [x] Cart (+ عملاً Checkout هم — نگاه کنید بخش ۳): صفحه واحد
  `/cart` روی `POST /api/v1/checkout` موجود ساخته شد، بدون
  بازنویسی مدل‌های `Order`/`Payment`

**نکته معماری مهم کشف‌شده حین بررسی:** مدل `Cart` از قبل ساخته شده
(نگاه کنید بخش ۹). مدل `Favorite` هم اضافه شد (نگاه کنید Product
Details → Top Bar در بخش ۲) — طبق بند ۵۱ Master Prompt این‌جا ثبت
شده بود: این دو باید به‌عنوان بخشی از خودِ کار Storefront ساخته
شوند (نه پیش‌نیاز مسدودکننده)، چون در فهرست بند ۶۹ جزو صفحات
Storefront‌اند نه Dashboard. صفحه کامل `/favorites` (لیست) هنوز
ساخته نشده — فقط Toggle/وضعیت تکی محصول کار می‌کند.

## 6. Architecture

**نوع:** Next.js App Router، Full-stack یکپارچه. API Routes زیر
`src/app/api/v1/...` (Versioned).

**لایه‌بندی:**
```
app/          - Routes (UI + API) - نازک، فقط orchestration
lib/          - Business logic, DB, auth, utils, validations
models/       - Mongoose Schemas
components/   - UI (ui/ = primitives, dashboard/, users/, categories/, ...)
config/       - env, app-wide constants
fonts/        - next/font/local loaders
```

**Auth Flow:** Mobile Number + OTP (sms.ir Pattern/Verify) → Session
Cookie (JWT با jose، HttpOnly، Secure در Production). اولین کاربر
تأییدشده = Super Admin، با یک Atomic insert روی Unique Index
(`src/models/SystemFlag.ts`) — نه `count()===0` که Race Condition دارد.

**Authorization (۳ لایه، هرکدام مستقل):**
1. `src/proxy.ts` — Optimistic redirect برای `/dashboard/*` (فقط UX،
   نه امنیت واقعی)
2. `src/app/(dashboard)/dashboard/layout.tsx` — Session واقعی از
   `getCurrentUser()`، Redirect اگر نبود یا نقش `customer` بود
3. `src/lib/auth/api-guard.ts` (`requireApiUser(permission)`) — لایه
   واقعی روی **هر** API Route؛ این تنها لایه‌ای است که واقعاً قابل
   اتکاست، چون ۱ و ۲ فقط ناوبری صفحه را کنترل می‌کنند نه هر Request را

**API Response Format (ثابت در کل پروژه):**
```
موفق: { success: true, data: T, message?: string, pagination?: {...} }
خطا:  { success: false, message: string, errors?: Record<string, string[]> }
```
هلپرها: `src/lib/utils/api-response.ts` (`apiSuccess`/`apiError`).

### Storefront Route/Page Standards (Master Workflow — بندهای ۱۹-۳۲)

استانداردهای اجباری زیر برای تمام صفحات/Routeهای Storefront برقرارند
(نه فقط Homepage)، اما طبق بند ۳۲ **یکجا برای کل Storefront پیاده
نمی‌شوند** — هنگام ساخت هر صفحه/ماژول به‌صورت متناسب همان بخش اضافه
می‌شود، طبق همان Workflow اصلی «Module → Implement → Test → Commit →
Push → STOP → Approval».

- **فایل‌های هر Route:** `page.tsx` (فقط Composition/Entry Point، بدون
  State غیرضروری) + `loading.tsx` (فقط اگر Route واقعاً Loading State
  دارد — Skeleton باید ساختار بصری واقعی همان صفحه را منعکس کند، نه
  Generic) + `error.tsx` (فقط اگر امکان خطای Runtime/Data Fetching
  دارد — بدون نمایش Stack Trace به کاربر، امکان Retry). `layout.tsx`
  فقط در صورت نیاز واقعی. `global-error.tsx`/`not-found.tsx` فقط اگر
  معماری فعلی Next.js لازمش کند.
- **Skeleton System:** Component های مشترک و Reusable
  (`ProductCardSkeleton`، `ProductGridSkeleton`, `HeroSkeleton`, ...)
  — نه بیش‌ازحد Generic؛ باید بدون Layout Shift و هماهنگ با UI واقعی
  باشند.
- **State Management:** Scope-based — UI محلی (Modal/Toggle/Carousel)
  با Local State، Server State (داده از Backend) با Server
  Components/Server-side Fetching تا حد امکان (نه قاطی با Client
  State)، Shared State (Cart/Favorites/Auth/Search/Filter) با یک
  معماری مشخص و متمرکز — نه پراکنده در Componentها. قبل از افزودن
  State Library جدید (Zustand/Redux/...) باید از کارفرما اجازه گرفته
  شود؛ فعلاً چنین Library ای در پروژه نیست.
- **Image Loading:** برای تصاویر اصلی (Product/Hero/Banner) الزامی
  است: Blur Placeholder قبل از نمایش تصویر کامل (Mesh Blur)، بدون
  Layout Shift (Aspect Ratio از ابتدا مشخص)، Transition نرم بعد از
  Load. یک Component استاندارد قابل استفاده مجدد (مثلاً
  `components/ui/optimized-image/`) باید این منطق را یک‌جا مدیریت
  کند — قبل از ساخت آن، بررسی شود که آیا از قبل چیزی مشابه وجود
  دارد (فعلاً وجود ندارد).
- **Accessibility:** Alt مناسب، `aria-label` لازم، Keyboard
  Navigation، Focus State، Contrast، Touch Target مناسب موبایل؛
  Skeleton نباید محتوای غیرضروری برای Screen Reader بسازد.

**وضعیت فعلی:** Mobile Bottom Bar (Phase ۱) یک Component ثابت بدون
Data Fetching/State پیچیده است، پس نیازی به `loading.tsx`/`error.tsx`
اختصاصی نداشت. این استانداردها از Phase ۲ به بعد (بخصوص جایی که
Fetch واقعی داده وجود دارد: Hero Slider، Product Carousels) رعایت
خواهند شد.

## 7. Tech Stack

| Package | Version | یادداشت |
|---|---|---|
| next | 16.3.1 | App Router, Turbopack, `proxy.ts` (نام جدید middleware از v16) |
| react / react-dom | 19.2.8 | |
| typescript | ^5 | |
| tailwindcss | ^4 | CSS-first config (`@theme inline` در globals.css) |
| mongoose | 9.9.3 | |
| mongoose-paginate-v2 | 1.9.5 | Pagination (لیست کاربران) |
| cloudinary | 2.10.1 | نصب شده، هنوز Wire نشده (Feature Products) |
| zod | 4.4.3 | Validation (Client + Server) |
| jose | 6.2.9 | JWT - Edge-runtime-safe |
| lucide-react | 1.33.0 | آیکون |
| recharts | 3.10.1 | نمودار Dashboard |
| clsx + tailwind-merge | - | ترکیب کلاس‌های Tailwind |
| vitest | latest | Unit Test |
| eslint / prettier | latest | + prettier-plugin-tailwindcss |
| jalaali-js | 2.0.1 | تبدیل تقویم شمسی↔میلادی (بدون وابستگی React) |

**تصمیمات مهم Stack:**
- Auth.js استفاده نشد؛ Session سفارشی با jose (Flow ساده Mobile+OTP،
  پرهیز از Over-engineering طبق بند ۷۹ Master Prompt)
- فقط ۴ وزن فونت IRANYekanX رجیستر شده (نه هر ۱۱ تا) — کاهش حجم Bundle
- `src/proxy.ts` نه `middleware.ts` (تغییر نام‌گذاری Next.js 16)

## 8. Folder Structure

```
src/
  app/
    (dashboard)/dashboard/
      page.tsx, layout.tsx, loading.tsx, error.tsx
      users/  page.tsx + [id]/page.tsx
      categories/  page.tsx + new/ + [id]/edit/
      products/  page.tsx + new/ + [id]/edit/ + loading.tsx + error.tsx
      settings/  page.tsx + colors/page.tsx + discounts/page.tsx + activity-log/page.tsx
                 + about-us/page.tsx + contact-us/page.tsx + faq/page.tsx
      orders/  page.tsx + new/ + [id]/page.tsx + loading.tsx + error.tsx
      discounts/  page.tsx
      amazing-offers/  page.tsx + new/ + [id]/edit/
      coupons/  page.tsx + new/ + [id]/edit/
      customers/  page.tsx + [id]/page.tsx
    (storefront)/
      layout.tsx, page.tsx (Homepage)
      account/  page.tsx + addresses/ + bank-info/ + edit-profile/ + wallet/
      products/[slug]/  page.tsx (فقط Top Bar + Gallery — Phase ۱)
    payment/result/page.tsx    - نتیجه پرداخت، Public (بدون Layout Dashboard)
    api/v1/
      auth/  otp/{request,verify}/route.ts, logout/route.ts
      users/  route.ts + [id]/route.ts + [id]/role/route.ts + [id]/status/route.ts
      categories/  route.ts + [id]/route.ts
      products/  route.ts + [id]/route.ts
      colors/  route.ts + [id]/route.ts
      orders/  route.ts + [id]/route.ts + [id]/status/route.ts
      amazing-offers/  route.ts + [id]/route.ts
      coupons/  route.ts + [id]/route.ts + validate/route.ts + check-code/route.ts
      discount-settings/  route.ts
      activity-log/  route.ts (فقط خواندنی)
      customers/  route.ts + [id]/route.ts + find-or-create/route.ts
      payments/  initiate/route.ts + callback/route.ts (Public)
      uploads/sign/route.ts
    login/page.tsx
    layout.tsx, page.tsx, globals.css
  components/
    ui/         - Button, Card, Badge, Input, Textarea, Combobox, Table,
                  Pagination, Skeleton, EmptyState, ErrorState, ConfirmDialog,
                  JalaliDatePicker, JalaliDateTimePicker
    dashboard/  - DashboardShell, KpiCard, charts, ...
    users/      - RoleBadge, UserStatusBadge, users-page-client, ...
    categories/ - CategoriesTree, CategoryForm
    products/   - ProductForm, ProductImageUploader, ImageCropModal,
                  VariantEditor, TechnicalSpecsEditor, ProductStatusBadge,
                  products-page-client
    settings/   - ColorsManager, ColorFormModal, DiscountSettingsForm,
                  ActivityLogPageClient, SocialLinksForm, ProvincesCitiesManager,
                  AboutUsForm, ContactUsForm, FaqManager, FaqFormModal
    orders/     - OrderForm, OrderItemsPicker, OrderDetailCard,
                  OrderStatusBadge, PaymentPanel, PaymentStatusBadge,
                  orders-page-client
    addresses/  - ProvinceCitySelect
    maps/       - NeshanMapPicker
    amazing-offers/ - AmazingOfferForm, AmazingOfferStatusBadge,
                  AmazingOfferCountdown, amazing-offers-page-client
    discounts/  - discounts-page-client (فقط خواندنی)
    coupons/    - CouponForm, CouponStatusBadge, CouponCodeGenerator,
                  coupons-page-client
    customers/  - customers-page-client, CustomerDetailCard, WalletManager
    auth/       - OtpLoginForm
    storefront/ - MobileTopBar/MobileBottomBar/HeroSlider/ProductCard/
                  SectionHeader/PageHeader/Footer/... (Homepage + Account)
                  + StorefrontChrome (تصمیم نمایش MobileBottomBar بر اساس مسیر)
                  + ProductTopBar/ProductImageGallery/ProductInfoHeader
                  + ProductPurchasePanel/ProductVariantSelector/
                    ProductVariantDetails/ProductQuantityStepper/
                    ProductAddToCartBar/ProductDescriptionCard
                    (Product Details)
                  + ProductFavoriteButton (Top Bar)
  config/env.ts
  fonts/index.ts
  lib/
    auth/       session.ts, otp.ts, current-user.ts, api-guard.ts
    cloudinary/ config.ts (server-only — signed uploads, secret never in client)
    db/         connect.ts
    constants/  rbac.ts, dashboard-nav.ts
    sms/        send-otp-sms.ts, send-order-status-sms.ts
    payment/    zarinpal.ts (server-only — merchant secret never in client),
                initiate-order-payment.ts (initiateOrderPayment — پرداخت ترکیبی Wallet+درگاه)
    orders/     create-order.ts (createOrder — منطق مشترک Dashboard + Checkout)
    audit/      log-activity.ts (Best-effort — مثل الگوی پیامک سفارش)
    discounts/  engine.ts, validate-coupon.ts, redeem-coupon.ts,
                generate-coupon-code.ts
    cart/       recompute-cart-item.ts (تابع خالص قیمت‌گذاری/در‌دسترس‌بودن),
                cart-service.ts (recalculateCart, applyCouponToCart, serializeCart)
    wallet/     check-wallet-adjustment.ts (تابع خالص), wallet-service.ts
                (adjustWalletBalance — Atomic با findOneAndUpdate+$inc)
    products/   resolve-categories.ts (resolveProductCategories — جایگزین امن populate("category")
                در برابر category خراب در DB؛ نگاه کنید Known Issues)
    storefront/ homepage-products.ts, get-product-detail.ts,
                get-is-favorite.ts,
                product-gallery-math.ts (منطق خالص گالری محصول)،
                product-purchase-math.ts (Variant/Quantity/Total)،
                bottom-sheet-math.ts (Drag-to-Dismiss، برای StorefrontSheet)
    import/     parse-excel.ts, validate-province-city-rows.ts (تابع خالص),
                import-provinces-cities.ts
    neshan/     config.ts (NEXT_PUBLIC_NESHAN_API_KEY + آدرس‌های پایه API)
    utils/      api-response.ts, cn.ts, format.ts, slugify.ts,
                pricing.ts, image-crop.ts, amazing-offer.ts, jalali.ts
    validations/ auth.ts, users.ts, categories.ts, category-depth.ts, products.ts,
                amazing-offers.ts, customers.ts, payments.ts, coupons.ts,
                discount-settings.ts, social-links.ts, cart.ts, wallet.ts,
                about-us.ts, contact-us.ts, faqs.ts
    dashboard/  overview.ts (عددهای صفحه اول پنل), tehran-period.ts (روز و ماه شمسی به وقت تهران)
  models/       SocialLinks.ts, Province.ts, City.ts, Cart.ts, Wallet.ts,
                WalletTransaction.ts, WalletTopup.ts, WithdrawalRequest.ts,
                User.ts, Otp.ts, SystemFlag.ts, Category.ts, Product.ts,
                Color.ts, Order.ts, Counter.ts, AmazingOffer.ts, Payment.ts,
                Coupon.ts, CouponRedemption.ts, DiscountSettings.ts,
                ActivityLog.ts, AboutUs.ts, ContactUs.ts, Faq.ts
  proxy.ts
public/fonts/  - IRANYekanX woff2 (۴ وزن)
scripts/vercel-env-sync.sh
```

## 9. Database Models

### User
`phoneNumber` (unique), `fullName?`, `role` (enum RBAC), `isActive`,
`lastLoginAt?`, `deletedAt` (Soft Delete), timestamps. Query Middleware
خودکار کاربران Soft-deleted را فیلتر می‌کند.

### Notification / NotificationRead (سیستم اطلاع‌رسانی — فقط درون‌برنامه‌ای)
`Notification`: `audience` (`public`|`user`)، `user` (null برای عمومی)،
`type` (announcement|promotion|coupon|special_offer|order|referral|
coupon_expiry|system)، `title`، `content` + `contentFormat` (`text` برای
شخصی؛ `html` فقط عمومیِ ادمین، Sanitize‌شده در سرور)، `imageUrl`
(فقط Cloudinary)، `link` (مسیر داخلی یا https)، `ref {kind,id}`،
`status` (draft|published|archived)، `publishAt`، `expiresAt`،
`dedupeKey` (Unique جزئی)، `createdBy`. **محتوا Snapshot است** (متن/کد/
مبلغ در لحظه ساخت)؛ `ref` فقط ردیابی است. `NotificationRead {user,
notification, readAt}` (Unique روی جفت). `User.notificationsSeenAt`
(اضافه‌شونده): «خواندن همه» فقط این را جلو می‌برد (`$max`)؛ مبنا =
`max(notificationsSeenAt, user.createdAt)` پس اعلان‌های قدیمی‌تر از
ثبت‌نام هرگز unread نمی‌شوند.

### Otp
`phoneNumber`, `codeHash` (HMAC، نه Plaintext), `expiresAt` (TTL Index
— MongoDB خودش پاک می‌کند), `attempts`, `consumedAt?`, `requestedIp?`.

### SystemFlag
`key` (unique), `value: boolean`. فقط برای قفل Atomic اولین Super Admin.

### Category
`name`, `slug` (unique, lowercase, `[a-z0-9-]+`), `parentId` (ref
Category | null — حداکثر عمق ۲ سطح، Validate شده در
`src/lib/validations/category-depth.ts` نه در خود Model)، `isActive`,
`sortOrder`, timestamps. + `imageUrl`/`imagePublicId`/
`imageBlurDataUrl` (اختیاری، Cloudinary + Mesh Blur) و
`showOnHomepage` (Boolean) — این چهار فیلد **فقط برای دسته سطح اول
معنا دارند**؛ اجرای این قانون در API است (نگاه کنید
`src/app/api/v1/categories`)، نه در خود Schema.

### Brand
Entity کاملاً مستقل (نه Variant، نه زیرمجموعه Category — طبق درخواست
صریح کارفرما در فرم محصول جدا از دسته‌بندی انتخاب می‌شود). `name`,
`slug` (unique, lowercase, `[a-z0-9-]+`)، `imageUrl`/`imagePublicId`/
`imageBlurDataUrl` (اختیاری، تصویر مربعی ۱:۱ + Cropper، دقیقاً هم‌الگو
با تصویر دسته‌بندی سطح اول)، `isActive`، `showOnHomepage`،
`sortOrder` — ساختار لیست‌تخت (بدون درخت) هم‌الگو با `Banner`
(Toggle فعال/غیرفعال + جابه‌جایی دستی با `sortOrder`)، timestamps.

مدیریت کامل: `src/components/brands/` (`BrandImageUploader` = کپی
`CategoryImageUploader` با Target «brand-image»، `BrandFormModal`،
`BrandsManager` = هم‌الگو با `BannersManager`) + صفحه
`/dashboard/brands` (Nav مستقل، در کنار «دسته‌بندی‌ها»). RBAC:
`BRANDS_READ/CREATE/UPDATE/DELETE` (Staff فقط Read، Admin کامل).

API: `GET/POST /api/v1/brands` (مدیریتی، Auth، همین Route هم برای
`BrandsManager` هم برای Combobox انتخاب برند در فرم محصول استفاده
می‌شود)، `PATCH/DELETE /api/v1/brands/[id]`، `GET
/api/v1/brands/homepage` (عمومی بدون Auth، فقط `isActive &&
showOnHomepage`، هم‌الگو با `/api/v1/categories/homepage`). حذف یک
برند، محصولات مرتبط را حذف نمی‌کند — فقط `Product.brand` آنها را
`null` می‌کند (بدون برند)، نه Cascade Delete.

`Product.brand`: `ObjectId | null`، ref `Brand`، **Nullable/Optional**
(نه `required` مثل `category`) — چون محصولات موجود قبل از این فیلد
برند نداشتند (Additive-only Schema Change؛ نگاه کنید بخش ۱۳ «فیلد
برند در فرم محصول» + یادداشت «Mongoose schema defaults don't
backfill» در بخش تصمیمات). فرم محصول (`ProductForm`) یک Combobox کاملاً
جدا از Combobox دسته‌بندی دارد (نه Nested، نه بخشی از Variant) با
گزینه «بدون برند».

Storefront: `BrandsSection` (`src/components/storefront/`) —
Server Component ساده (بدون Auto-Scroll RTL چون هنوز صفحه
`/brands/[slug]` وجود ندارد و کارت‌ها فعلاً Link ندارند)، در صفحه
اصلی بعد از `FreeShippingBanner`/قبل از `AmazingOffersSection` رندر
می‌شود، فقط برندهای `isActive && showOnHomepage` را نشان می‌دهد.

### Color
`name` (unique)، `hexCode` (`#RRGGBB`، Uppercase)، `isActive`،
`sortOrder`، timestamps. مستقل از Product — هر Variant حداکثر یک
`colorId` می‌تواند داشته باشد (نه بیشتر؛ تصمیم آگاهانه چون هر Variant
معادل یک SKU مشخص است). حذف رنگی که روی حداقل یک محصول استفاده شده،
مسدود می‌شود (نه Cascade) تا Variant بدون رنگ باقی نماند.

### Product
`title`, `slug` (unique)، `description?`, `technicalDescription?`,
`technicalSpecifications: {key,value}[]` (کاملاً Flexible، Hard-code
نشده)، `category` (ref Category, required)، `brand` (ref Brand,
**nullable, optional** — نگاه کنید بخش «Brand» بالا)، `images:
{url,publicId}[]`
(حداکثر ۱۰، از Cloudinary)، `variants` (حداقل ۱، هرکدام: `unit`
[تخته/عدد/جفت/متر/متر مربع]، `colorId?` [ref Color، حداکثر یکی]،
`attributes: {name,value}[]` [اندازه/شانه/تراکم/... — رنگ دیگر اینجا
نیست، فیلد اختصاصی خودش را دارد]، `sku?`، `price`، `discountPercent`،
`discountAmount`، `stock`، `isActive`)، `status` (draft/published/
archived)، `seo` (title?/description?)، `deletedAt` (Soft Delete)،
timestamps.

قیمت نهایی هر Variant با `computeFinalPrice()` در
`src/lib/utils/pricing.ts` محاسبه می‌شود (درصد و مبلغ ثابت هردو
پشتیبانی می‌شوند) — این تابع منبع واحد محاسبه قیمت در کل پروژه است،
هم API هم UI از همین استفاده می‌کنند.

### Order
`orderNumber` (عدد صحیح یکتا، تولیدشده Atomic از `Counter`، شروع از
۱۰۰۰۱)، `customer` (ref User)، `items[]` (هرکدام **Snapshot کامل**
لحظه سفارش: عنوان، واحد، نام رنگ، ویژگی‌ها، قیمت واحد نهایی، تعداد،
جمع — نه فقط رفرنس، چون تغییر بعدی قیمت/محصول نباید سفارش‌های قبلی را
دستکاری کند)، `shippingAddress` (Embedded: گیرنده/موبایل/استان/شهر/
آدرس/کدپستی)، `subtotal`، `shippingCost`، `shippingMethod`
(`free`/`prepaid`/`postpaid`؛ `null` در سفارش‌های قبل از FIX-004)، `discount` (Snapshot —
جزئیات زیر)، `totalAmount` (= `subtotal + shippingCost -
discount.amount`، هرگز منفی)،
`paymentMethod` (online/cash/split)، `prepaymentPercent/Amount`،
`remainingAmount` (محاسبه‌شده توسط `computePrepayment()` در
`pricing.ts` — کاربر هرگز مستقیماً مبلغ را وارد نمی‌کند، فقط درصد را
برای حالت split)، `status` (State Machine، بخش زیر)، `statusHistory[]`
(هر رکورد: وضعیت، زمان، `changedBy` [ref User]، `note?` اختیاری — یک
رکورد اولیه با وضعیت `pending` موقع ساخت سفارش هم ثبت می‌شود)، `notes`
(یادداشت کلی سفارش، مجزا از یادداشت هر تغییر وضعیت)، timestamps.

**Order Status State Machine** (`src/lib/constants/order-status.ts`):
`pending → confirmed → processing → ready_to_ship → shipped →
delivered`، با `cancelled` مجاز از هر مرحله قبل از ارسال، و `returned`
فقط بعد از `shipped`/`delivered`. `cancelled`/`returned` نهایی
هستند. تمام تغییرات وضعیت (چه از UI چه مستقیم API) از
`canTransitionOrderStatus()` عبور می‌کنند — این تابع منبع حقیقت
انتقال وضعیت است، هم UI (کدام گزینه‌ها را نشان بدهد) هم API (کدام
تغییر واقعاً مجاز است) از همین استفاده می‌کنند. لغو/مرجوعی موجودی
Variant را خودکار برمی‌گرداند.

**اطلاع‌رسانی پیامکی تغییر وضعیت:** `src/lib/sms/send-order-status-sms.ts`
با متد **Bulk** sms.ir (نه Pattern/Verify مثل OTP، چون این پیام‌ها
اطلاع‌رسانی عمومی‌اند نه کد تأیید حساس زمان و نیازی به Template
تأییدشده ندارند) در هر تغییر وضعیت (هم ساخت سفارش هم هر Transition
بعدی) برای مشتری ارسال می‌شود. **Best-effort:** اگر ارسال پیامک شکست
بخورد، فقط در Log ثبت می‌شود و درخواست اصلی (ساخت سفارش/تغییر وضعیت)
هرگز به همین دلیل Fail نمی‌شود.

### Counter
`key` (unique)، `value`. Helper عمومی `getNextSequence(key)` برای
شماره‌گذاری اتمیک (فعلاً فقط `orderNumber` از آن استفاده می‌کند).

### AmazingOffer
`productId` (ref Product)، `variantId` (ObjectId — منطبق بر `_id`
داخل `Product.variants`، نه یک Ref مستقل چون Variant زیرسند است نه
Collection جدا)، `discountType` (`percent` | `fixed`)، `discountValue`،
`startAt`، `endAt` (بند ۲۵)، `isActive` (سوییچ دستی ادمین برای توقف/
لغو Offer، **مستقل** از زمان‌بندی — یعنی وضعیت نهایی همیشه ترکیب هر دو
است، نه فقط یکی)، timestamps. بدون Snapshot از عنوان/قیمت محصول —
برخلاف `Order.items[]`، این یک Overlay تبلیغاتی زنده است و باید همیشه
از محصول واقعی بخواند، نه یک رکورد مالی که نباید عوض شود.

`getAmazingOfferStatus()` در `src/lib/utils/amazing-offer.ts` تنها
مرجع محاسبه وضعیت (`scheduled`/`active`/`expired`/`paused`) است — هم
API هم UI از همین استفاده می‌کنند (بند ۲۶: «Countdown فقط برای UX است
و منبع حقیقت باید Backend باشد»). هنگام ساخت Offer جدید، اگر Variant
موردنظر از قبل یک Offer فعال/زمان‌بندی‌شده منقضی‌نشده داشته باشد، ساخت
مسدود می‌شود (۴۰۹) تا دو تخفیف شگفت‌انگیز همزمان روی یک Variant نباشد.

### Payment
`order` (ref Order)، `amount` (تومان — فقط سهم آنلاین قابل‌جمع‌آوری،
نه همیشه `Order.totalAmount`)، `provider` (`zarinpal` | `sepehr` | `manual`؛
Enum باز برای افزودن Gatewayهای دیگر بعداً)، `status`
(`pending`/`processing`/`paid`/`failed`/`cancelled`/`refunded`/
`partially_paid` — دقیقاً enum بند ۳۱)، `authority` (شناسه تراکنش
زرین‌پال، unique — مانع دو Payment با یک Authority)، `refId` (فقط بعد
از تأیید موفق)، `cardPan`، `description`، `initiatedBy` (کارمند/ادمینی
که لینک را ساخته)، `paidAt`، `failureReason`.

هر سفارش می‌تواند چند رکورد `Payment` داشته باشد (هر تلاش پرداخت یک
رکورد؛ اگر یک لینک هنوز `pending`/`processing` باشد، به‌جای رکورد
جدید همان لینک بازگردانده می‌شود). مبلغ واقعی «پرداخت‌شده» یک سفارش با
جمع `amount` رکوردهای `paid` محاسبه می‌شود، نه یک فیلد جداگانه — دو
منبع حقیقت برای همان عدد ساخته نمی‌شود.

`src/lib/payment/zarinpal.ts` تنها نقطه تماس با API زرین‌پال است (v4،
`currency: "IRT"` چون کل پروژه با تومان کار می‌کند). آدرس‌های
Sandbox/Production فقط از `env.ZARINPAL_MODE` مشتق می‌شوند. مسیر
`GET /api/v1/payments/callback` عمداً بدون Auth Guard است — مرورگر
مشتری (نه کارمند لاگین‌شده در Dashboard) به آن هدایت می‌شود — و مبلغ
Verify همیشه از رکورد ذخیره‌شده `Payment.amount` خوانده می‌شود، هرگز
از Query String که قابل‌دستکاری توسط کاربر است. موفقیت پرداخت وضعیت
`Order.status` را خودکار تغییر نمی‌دهد؛ آن State Machine یک تصمیم
آگاهانه ادمین در Dashboard می‌ماند.

#### درگاه‌های ماژولار (Zarinpal + Sepehr) — Nov 2026
- ساختار: `src/lib/payment/gateways/` — `types.ts` (Interface `PaymentGateway`:
  `requestPayment` / `buildPaymentUrl` / `verifyPayment` / `extractReceipt?`)،
  `zarinpal-gateway.ts` و `sepehr-gateway.ts` (Adapter)، `index.ts` (ثبت:
  `getGateway(id)` و `getActiveGateway()`). منطق مالی مشترک (Claim اتمیک،
  Idempotency، کیف پول) فقط در `process-gateway-callback.ts` و
  `process-topup-callback.ts` است. افزودن درگاه جدید (مثلاً به‌پرداخت):
  یک Adapter + یک `case` در `getGateway` + مقدار در `OnlineGatewayId` +
  Route `callback/<gateway>` برای سفارش و شارژ.
- انتخاب درگاه فعال: env `PAYMENT_GATEWAY` (`zarinpal` پیش‌فرض | `sepehr`)؛
  با `sepehr` متغیر `SEPEHR_TERMINAL_ID` (۸ رقم) اجباری است. `SEPEHR_BASE_URL`
  اختیاری (پیش‌فرض `https://sepehr.shaparak.ir`). `ZARINPAL_MERCHANT_ID` هنوز
  در Schema اجباری است. تصمیم: پیش‌فرض زرین‌پال ماند؛ سوییچ فقط env.
- هر `Payment`/`WalletTopup` با `provider` خودش Verify می‌شود (نه درگاه فعال).
  فیلدهای جدید: `Payment.gatewayToken`، `digitalReceipt` (Unique جزئی)؛
  `WalletTopup.provider/gatewayToken/digitalReceipt`.
- Callbackها: زرین‌پال همان مسیر قبلی (GET). سپهر:
  `POST|GET /api/v1/payments/callback/sepehr` و
  `/api/v1/wallet/topup/callback/sepehr` (Redirect با ۳۰۳).
- سپهر: مبلغ ریال (× ۱۰)؛ `InvoiceID` = UUID تصادفی ما (در `authority`)؛
  Callback شامل توکن نیست. `respcode`/`amount` Callback قابل جعل‌اند: فقط
  `respcode≠0` (لغو/Timeout) شکست قطعی است؛ ناسازگاری داده بدون Advice و
  بدون تغییر وضعیت نادیده گرفته می‌شود؛ مبلغ نهایی فقط از `ReturnId` در
  Advice. `Duplicate` = موفق. `NOK -3`/شبکه = Retry؛ سایر کدهای NOK =
  `pending + needsManualReview` (بدون استرداد/اعلان شکست). رسید تکراری →
  Advice نمی‌خورد، بررسی دستی. Rollback سپهر پیاده نشد (پیش‌فرض غیرفعال).
- Cron آشتی‌سازی شارژ برای سپهر Verify نمی‌کند (رسید دیجیتال فقط در Callback
  هست)؛ رکورد pending می‌ماند و بعد از ۴۸ ساعت علامت بررسی دستی می‌گیرد.
- ⚠️ TODO/ریسک Deploy (NOT VERIFIED): سپهر GetToken/Advice را فقط از IPهای
  ثبت‌شده می‌پذیرد (خطای -2/-5)؛ Vercel IP ثابت ندارد (Static IPs یا Proxy
  لازم است). ایمیل سپهر از پورت 8081 روی IP 92.242.223.125 می‌گوید؛ مستند
  4.0.2 پورتی ذکر نمی‌کند. ترمینال تا اولین تراکنش موفق ۱۰٬۰۰۰ ریال محدود است.
  تست زنده با ۱۰۰۰ تومان انجام نشده. TODO: تست Integration روی Mongo واقعی،
  Dashboard برای صف بررسی دستی.

#### لینک پرداخت `/pay/<token>` — Nov 2026
- مدل `PaymentLink` (`order`، `token` یکتا ۳۲ نویسه base64url تصادفی، `expiresAt`
  = ۷۲ ساعت، `createdBy`، `revokedAt`). `Payment.paymentLink` اختیاری.
- Dashboard: دکمه «ساخت لینک پرداخت» → `POST /api/v1/payments/links`
  (`PAYMENTS_MANAGE`) لینک `/pay/<token>` می‌سازد (لینک معتبر قبلی دوباره
  برمی‌گردد). دیگر لینک خام درگاه ساخته/نمایش داده نمی‌شود؛ Payment فقط وقتی
  ساخته می‌شود که پرداخت‌کننده روی صفحه «پرداخت» بزند.
- صفحه عمومی `/pay/[token]` (noindex، `referrer: no-referrer`): فقط شماره سفارش،
  مبلغ مانده و انقضا. حالت‌ها از DB: payable / processing / paid / unavailable
  (`status` در Query فقط پیام راهنما برای حالت پرداخت‌نشده است، هرگز موفقیت).
- `POST /api/v1/pay/[token]/start` (عمومی): فقط توکن؛ همان
  `initiateOrderPayment` (Claim اتمیک، مبلغ از DB) با `initiatedBy = createdBy`
  لینک و `useWallet=false`. سفارش لغوشده/نقدی/کاملاً پرداخت‌شده/لینک
  منقضی‌شده یا ابطال‌شده رد می‌شود.
- بازگشت از درگاه: Callbackهای سفارش (زرین‌پال و سپهر) با
  `getPaymentLinkReturnPath` اگر Payment از لینک شروع شده باشد به
  `/pay/<token>?status=…` برمی‌گردند؛ وگرنه `/payment/result`.
- ⚠️ دامنه Callback باید دقیقاً دامنه ثبت‌شده نزد زرین‌پال/سپهر باشد؛
  `NEXT_PUBLIC_APP_URL` را در Vercel روی `https://saghatchi.ir` بگذارید (اگر خالی
  باشد به `VERCEL_URL` برمی‌گردد و زرین‌پال «دسترسی از این دامنه مجاز نیست» می‌دهد).
- TODO: Rate limit روی `/pay/*/start`، ابطال دستی لینک در Dashboard،
  لغو/ثبت پرداخت مجدد توسط خود مشتری از صفحه سفارش (هنوز `/payments/initiate`
  فقط ادمین).

### Bank
مرجع بانک‌ها برای انتخاب هنگام ثبت چک (و آماده برای استفاده مجدد در
حساب‌های بانکی فروشگاه در Phase ۲): `name` (unique)، `logoUrl`/
`logoPublicId` (اختیاری، Cloudinary)، `isActive`، `sortOrder`. بدون
DELETE — چک‌های قدیمی ممکن است به یک بانک ارجاع داشته باشند؛
غیرفعال‌سازی جایگزین حذف است.

### Banner
بنرهای Hero Slider صفحه اصلی Storefront (Settings → اسلایدر):
`title`، `subtitle?`، `ctaLabel?`، `href`، `imageUrl`/`imagePublicId`
(Cloudinary)، `imageBlurDataUrl?` (Base64 تولیدشده هنگام آپلود —
مصرف در Storefront با `placeholder="blur"` خود Next.js Image، طبق
بند ۲۷-۳۰ Master Workflow برای Mesh Blur)، `isActive`، `sortOrder`.
هم‌الگو با `Bank` — بدون DELETE سخت، فقط Toggle فعال/غیرفعال.

### Check
`bank` (ref Bank)، `issuer` (نام/نام‌خانوادگی/کدملی — Subdocument
`_id: false`)، `receiver` (ref User، محدود در API به
role=admin|super_admin)، `guarantor` (اختیاری، همان شکل issuer اما
کدملی اختیاری)، `phoneNumber`، `receivedDate`/`dueDate` (Date —
سررسید باید >= دریافت)، `amount` (Number، تومان)، `checkSeries`/
`checkNumber` (هر دو حداکثر ۶ رقم)، `sayadiId` (دقیقاً ۱۶ رقم)،
`status` (enum قابل توسعه — `src/lib/constants/check-status.ts`؛ فقط
`not_registered`/`registered`/`returned`/`transferred` در Phase ۱
فعال‌اند، بقیه — `pending_collection`/`collected`/`bounced`/`voided` —
برای Phaseهای بعدی رزرو شده‌اند)، `transferredTo`، `returnInfo`
(`returnedAt`, `returnedToName`, `returnedToNationalId`, `reason`)،
`createdBy` (ref User).

عمداً بدون فیلد ارجاع به `Order` — طبق Master Prompt این ارتباط باید
از طریق `Payment` برقرار شود (Phase ۲: یک `Payment` از نوع «چک» به
`Check` اشاره می‌کند)، نه اینکه `Check` مستقیماً بداند به کدام سفارش
تعلق دارد؛ این باعث می‌شود `Check` یک Entity مستقل و قابل‌استفاده‌ی
مجدد بماند. بدون API حذف — عودت/انتقال Status را تغییر می‌دهند و در
`returnInfo`/`transferredTo` ثبت می‌شوند، رکورد هرگز پاک نمی‌شود.
منطق مجازبودن عودت/انتقال (`canReturnCheck`/`canTransferCheck` در
همان فایل Status) هر دو فقط روی وضعیت `registered` اجازه می‌دهند.

### ActivityLog
Append-only (بند ۵۳). `actor` (ref User)، `actorName` (Snapshot —
عمداً Populate زنده نیست، تا اگر کاربر بعداً نامش را عوض کرد یا حذف
شد، متن لاگ همچنان خوانا بماند)، `action` (رشته آزاد مثل
`"user.role_changed"`)، `targetType`، `targetId`، `description` (جمله
آماده فارسی برای نمایش)، `createdAt`. بدون فیلد `updatedAt` و بدون
API ویرایش/حذف — یک Audit Trail واقعی باید غیرقابل‌دستکاری بماند.
ثبت آن (`src/lib/audit/log-activity.ts`) کاملاً Best-effort است،
دقیقاً با همان الگوی پیامک وضعیت سفارش: اگر نوشتن لاگ شکست بخورد،
عملیات حساس اصلی (که لاگ قرار بود آن را ثبت کند) هرگز متوقف یا
Rollback نمی‌شود.

**Planned models:** Address (فعلاً به‌صورت Embedded داخل Order است؛
Address Book مستقل مشتری بخشی از Storefront/Account است).

### Coupon
Entity کاملاً مستقل (نه فیلد داخل Product/Order — طبق تأکید صریح
Master Prompt بند ۲۵). `code` (یکتا، همیشه Uppercase ذخیره می‌شود)،
`discountPercentage`، `maxDiscountAmount` (`null` = بدون سقف —
عمداً `null` نه `0`، تا «بدون محدودیت» با «سقف صفر» اشتباه نشود)،
`minOrderAmount`، `startsAt` (اختیاری) و `expiresAt`، `status`
(`active`/`inactive`)، `type` (`public`/`private`)، `allowedUsers[]`
(ref User، فقط برای Private معنا دارد)، `usageLimit` (`null` =
نامحدود)، `usedCount`، `perUserLimit` (`null` = نامحدود).

### CouponRedemption
یک رکورد به‌ازای هر استفاده موفق: `coupon`، `user`، `order` (Unique —
یک سفارش هرگز نمی‌تواند دو رکورد Redemption داشته باشد)،
`discountAmount`، `createdAt`. جدا از `Coupon.usedCount` نگه داشته
می‌شود چون محدودیت هر کاربر (`perUserLimit`) نیاز به شمارش رکوردهای
مخصوص همان کاربر دارد که یک شمارنده سراسری روی خود Coupon نمی‌تواند
جواب بدهد.

**رزرو اتمیک ظرفیت (بند ۲۸ — جلوگیری از Race Condition):**
`reserveCouponUsage()` در `src/lib/discounts/redeem-coupon.ts` با یک
`findOneAndUpdate` تک‌مرحله‌ای که شرط `usedCount < usageLimit` را در
همان Query می‌گنجاند، ظرفیت را رزرو می‌کند — اگر دو درخواست همزمان به
آخرین ظرفیت برسند، فقط یکی از آن‌ها سند را Match و آپدیت می‌کند،
دیگری `null` می‌گیرد و رد می‌شود؛ به همین دلیل «شمارش سپس افزایش» در
دو Query جدا هرگز استفاده نشده. اگر ساخت Order بعد از رزرو موفق شکست
بخورد، `releaseCouponReservation()` جبران می‌کند (کم کردن `usedCount`)
تا ظرفیت محدود یک Coupon هرگز به‌خاطر یک سفارش ناموفق هدر نرود.
محدودیت هر کاربر (`perUserLimit`) فقط یک‌بار، قبل از رزرو، بررسی
می‌شود (نه داخل یک Transaction) — چون در معماری فعلی سفارش‌ها فقط
توسط کارمند و به‌صورت یکی‌یکی از Dashboard ساخته می‌شوند (نه Storefront
عمومی هم‌زمان)؛ این محدودیت در Known Issues ثبت شده و باید قبل از
باز شدن Coupon به Storefront بازبینی شود.

### DiscountSettings (Singleton)
یک سند با `_id` ثابت (`"discount-settings"`)، ساخته‌شده Atomic توسط
`getDiscountSettings()` (`findOneAndUpdate` + `upsert`، نه
find-then-create، تا دو درخواست همزمان اول هرگز دو سند نسازند).
فیلدها: `onlinePaymentRewardEnabled/Percentage`،
`mixedPaymentRewardEnabled/Percentage` (بند ۳۸).

### ShippingSettings (Singleton)
هم‌الگو دقیق با `DiscountSettings` (`_id: "shipping-settings"`,
`getShippingSettings()` با upsert Atomic). فیلدها:
`freeShippingEnabled` (پیش‌فرض false)، `freeShippingThreshold`
(تومان، پیش‌فرض ۵۰۰۰۰۰ فقط به‌عنوان مقدار پیشنهادی اولیه)،
`prepaidShippingCost` (تومان، پیش‌فرض `null`؛ مبلغ ثابت پیش‌کرایه).
مصرف: `getShippingRules()` در سبد، سفارش و صفحه محصول، و
`FreeShippingBanner` روی صفحه اصلی. روش ارسال هر محصول در
`Product.shippingMethod` است (`prepaid`/`postpaid`؛ محصول قدیمی = `postpaid`).

### Favorite
`user` (ref User) + `product` (ref Product)، Index یکتا روی
`(user, product)` — یک ردیف به‌ازای هر علاقه‌مندی. فقط `createdAt`
(بدون `updatedAt`). Toggle از `POST /api/v1/favorites/toggle`
(`requireAuthenticatedUser`). مصرف: دکمه قلب Top Bar صفحه محصول
(بخش ۲) + صفحه کامل لیست `/favorites` (بخش ۳، همان Toggle برای حذف
از لیست هم استفاده می‌شود).

### Order.discount (Snapshot)
`source` (`"coupon"` | `"payment_reward"`)، `amount`،
`discountPercentage`، `coupon` (ref Coupon، `null` برای Reward)،
`couponCode` (`null` برای Reward)، `rewardType` (`"online"` |
`"mixed"`، `null` برای Coupon). این یک Snapshot است نه Reference زنده
(بند ۳۱) — اگر Coupon بعداً ویرایش یا حذف شود، سابقه سفارش‌های قبلی
تغییر نمی‌کند.

**موتور محاسبه متمرکز** (`src/lib/discounts/engine.ts`, بند ۴۲):
`computeCouponDiscount()`, `computePaymentReward()`, و
`resolveOrderDiscount()` تنها جایی هستند که ریاضی تخفیف انجام
می‌شود؛ هیچ API یا Component دیگری این محاسبه را تکرار نمی‌کند.
اعتبارسنجی شرایط Coupon (بند ۲۷) در `validate-coupon.ts` عمداً یک
تابع خالص است که یک Coupon از قبل Fetch‌شده و یک شمارش از‌قبل‌انجام‌شده
می‌گیرد، نه اینکه خودش با DB کار کند — این جداسازی باعث شد تمام
حالت‌های بند ۴۵ (منقضی/غیرفعال/Private غیرمجاز/سقف مصرف/...) بدون
راه‌اندازی MongoDB قابل تست باشند (`validate-coupon.test.ts`).

### Review (`src/models/Review.ts`)

`product`، `user`، `rating` (int 1–5)، `text` (Plain، ≤۴۸۰)، `recommendation`
(`recommend|not_recommend`)، `status` (`pending|approved|rejected`)،
`isVerifiedBuyer`، `order`، `images[{url,publicId,width,height}]` (≤۲،
ابعاد از Cloudinary)، `moderatedBy`، `moderatedAt`، `rejectionReason`،
`deletedAt`. Indexها: `{product,status,createdAt:-1}`، `{status,createdAt:-1}`،
`{user,createdAt:-1}`، Unique جزئی `{user,product}` (`deletedAt` null).

## 10. UI System (Design Tokens)

منبع: `src/app/globals.css`، منطبق با بخش ۱۳-۱۷ Master Prompt.

- **Background:** سفید (`#ffffff`) — فقط Light Mode
- **Border:** `#e4e4e7` (Light Gray)
- **Primary/Accent:** Indigo `#4f46e5` — فقط CTA/Highlight، نه پس‌زمینه گسترده
- **Radius:** ظریف — `sm: 6px, md: 10px, lg: 14px` (هرگز Bubble-like)
- **Font:** IRANYekanX Pro (فقط ۴ وزن: 400/500/600/700)
- **جهت:** `dir="rtl"` روی `html`, `lang="fa"`
- **Product Image Ratio:** 3:4 (هنوز پیاده‌سازی نشده — موقع Products)

فایل Skill طراحی کاربر (`mobile-app-ui-design`) فقط برای اصول کلی
(Grid، Hierarchy، Thumb Zone) استفاده شد؛ پیش‌فرض‌های ظاهری متضاد با
Master Prompt (Radius بزرگ، Glassmorphism) نادیده گرفته شدند.

### Storefront Design Tokens (جدا از Dashboard)

Storefront یک ست Token کاملاً مستقل دارد (`--sf-*` در
`src/app/globals.css`, داخل کلاس `.storefront` که در
`(storefront)/layout.tsx` اعمال می‌شود) — Token های Dashboard
(`--color-primary` ایندیگو و بقیه) دست‌نخورده باقی می‌مانند (بخش
«Do Not Change» زیر).

پالت (بر اساس رفرنس رنگی کاربر، navy/blue):
- `--sf-accent: #499bed` — دکمه اصلی/بج/حالت فعال
- `--sf-accent-hover: #3a86d6`
- `--sf-accent-soft: #daeaff` — پس‌زمینه ملایم/Hover
- `--sf-accent-light: #a1c6f6`
- `--sf-ink: #031725` — متن/عناصر خیلی پررنگ
- `--sf-ink-soft: #022e5b` — کارت «درباره ما» و مشابه

Component های Storefront باید از این Variableها با کلاس‌های
Arbitrary-value Tailwind استفاده کنند (مثل `bg-[var(--sf-accent)]`)،
هرگز از `bg-primary` که مخصوص Dashboard است.

اسکرین‌شات‌های رفرنس بصری (persboy.ir — یک فروشگاه میوه/سبزیجات) فقط
برای **ساختار Layout** استفاده شدند (چیدمان Header، جای جستجو، نحوه
اسلایدر/کارت‌ها) نه سبک بصری — طبق تأکید صریح بند ۳۶ Master Prompt
("Do NOT make it look like a fruit/vegetable store")، رنگ سبز آن‌ها
عمداً با پالت navy/blue بالا جایگزین شد.

## 11. Git Workflow

**سیاست فعلی (تصمیم مالک 2026-12-24؛ جایگزین همه سیاست‌های قبلی):**

- `docker-migration` تنها Branch کاری است: Feature، رفع باگ، Docker و VPS همه مستقیم روی همین Branch.
- `main` منجمد است: هیچ Commit، Push یا ادغامی روی آن انجام نمی‌شود و `main` هم در `docker-migration` ادغام نمی‌شود. تغییر این وضع فقط با دستور صریح مالک.
- Vercel از پروژه کنار گذاشته شده است؛ سازگاری با آن دیگر شرط نیست. حذف کد و تنظیمات باقی‌مانده آن کار جداگانه است.
- `main` روی `4f63b87` مانده است. برگرداندن آن به `dd6368c` با Force Push را محافظت Branch در GitHub رد کرد. همه Commitهای `main` در `docker-migration` هستند. **روی `main` از `git revert` استفاده نشود:** اگر روزی `docker-migration` در آن ادغام شود، اصلاح پرداخت بی‌صدا حذف می‌ماند.

**همچنان اجباری قبل از هر Push:** Lint، Typecheck، Test و Build موفق باشند؛ `CLAUDE.md` به‌روز شود؛ بدون Secret در Commit.
**ایمیل Commit:** `persboy.dev@gmail.com`

## 12. Git History (خلاصه)

همه Featureهای بخش ۳ Merge شده‌اند؛ Branchهای موقت (`dashboard/ui`,
`dashboard/backend`, `users/ui`, `users/backend`, `categories/ui`,
`chore/vercel-env-sync`) بعد از Merge حذف شدند. از این پس طبق سیاست
بخش ۱۱، توسعه مستقیماً روی `main` ثبت می‌شود.

## 13. Important Decisions Log

**🔔 سیستم اطلاع‌رسانی (Notification System) — فاز نهایی:**
- منطق فقط در `src/lib/notifications/`: `visibility.ts` (تنها تعریف
  «قابل مشاهده»)، `queries.ts` (لیست/شمارش/خواندن)، `service.ts` (تنها
  نقطه ساخت)، `events.ts` (`notifyOrderCreated`, `notifyOrderStatusChanged`,
  `notifyPaymentResult`, `notifyCouponCreated`, `notifyReferral*`)،
  `scheduled.ts` (منطق Cron)، `templates.ts` (همه متن‌ها)، `dedupe.ts`.
  Event Bus/Queue/Worker ساخته نشد.
- Best-effort فقط برای اعلان اطلاعاتی بعد از موفقیت عملیات اصلی
  (سفارش، پرداخت، رفرال، کوپن). ساخت دستی ادمین Best-effort نیست.
- Guest فقط اعلان عمومی می‌بیند و Read State ندارد (`isRead: true`،
  `unread-count` = ۰). کاربر: عمومی + شخصیِ خودش. اعلان دیگران/Draft/
  منقضی/زمان‌بندی‌شده = ۴۰۴. پاسخ‌ها `Cache-Control: private, no-store`
  (Cache عمومی عمداً حذف شد؛ درستی مهم‌تر).
- API: `GET /api/v1/notifications`, `/unread-count`, `/:id`,
  `PATCH /:id/read`, `PATCH /read-all`؛ ادمین: `/api/v1/notifications/manage`
  (+`/:id`) با `NOTIFICATIONS_READ/MANAGE` (Admin و Super Admin). پیشوند
  `/admin` استفاده نشد (با convention پروژه نمی‌خواند).
- انتشار → فقط Archive؛ حذف واقعی فقط Draft. منقضی‌شده حذف نمی‌شود؛
  فقط از Queryهای نمایش خارج می‌شود و در Admin با Badge «منقضی» دیده می‌شود.
- Rich Text: Tiptap (`ssr:false`، dynamic) در Dashboard؛ Sanitize سمت
  سرور با `sanitize-html` (Allowlist در `sanitize.ts`، هنگام ذخیره و
  هنگام خروجی). اعلان شخصی فقط متن ساده. تصویر شاخص فقط Cloudinary
  (`notification-image` در `/api/v1/uploads/sign`).
- Cron: `vercel.json` با **دو Slot** روی همان Route: `30 6 * * *` و
  `30 7 * * *` (UTC؛ ۱۰:۰۰ و ۱۱:۰۰ تهران) → `GET /api/v1/cron/notifications`
  (فقط احراز هویت با `CRON_SECRET`؛ بدون Secret ۵۰۳) →
  `runScheduledNotifications`. **محدودیت Vercel:** در Hobby دقت Cron
  ساعتی است (Slot اول بین ۰۶:۰۰ تا ۰۶:۵۹ UTC اجرا می‌شود) پس ۱۰:۰۰ تهران
  **تضمین‌شدنی نیست**. اگر Slot اول قبل از ۱۰:۰۰ تهران اجرا شد `not_due`
  است (بدون Skip روز)، و Slot دوم همان روز اعلان را می‌سازد؛ اگر Slot اول
  بعد از ۱۰:۰۰ اجرا شد، Slot دوم `already_ran` است (`dedupeKey` روزانه، بدون
  Duplicate). زمان تحویل در Hobby بین ۱۰:۰۰ تا حدود ۱۱:۵۹ تهران؛ در Pro
  (دقت دقیقه) دقیقاً ۱۰:۰۰. `hasReachedLocalTime` نگه داشته شده. ساعت/دقیقه/Time Zone/۲۴
  ساعت از env (`SPECIAL_OFFER_NOTIFICATION_HOUR/MINUTE`,
  `NOTIFICATION_TIMEZONE`, `COUPON_EXPIRY_REMINDER_HOURS`). اگر ساعت env را
  عوض کردی، Schedule در `vercel.json` را هم هماهنگ کن (Vercel Cron فقط UTC).
- اعلان روزانه شگفت‌انگیز: تعداد **محصولاتِ** Offer فعالی که `createdAt`
  آن‌ها بعد از آخرین اعلان روزانه است (بدون تغییر مدل AmazingOffer). صفر
  = اعلان نمی‌سازد (روز بعد جبران می‌شود). `dedupeKey` روزانه.
- یادآوری انقضای کوپن: فقط کوپن `private` فعال، شروع‌شده، منقضی‌نشده،
  کمتر از `COUPON_EXPIRY_REMINDER_HOURS` تا انقضا، مصرف‌نشده توسط آن
  کاربر؛ `dedupeKey = coupon-expiry:{coupon}:{user}:{h}h`.
- کوپن: چک‌باکس «اطلاع‌رسانی به کاربران» (پیش‌فرض false، فقط هنگام
  ساخت): public → اعلان عمومی؛ private → اعلان شخصی برای هر کاربر مجاز.
  پاداش دعوت دیگر کوپن نیست (FIX-012، بخش ۲).
- Order: اعلان‌های ثبت سفارش، هر وضعیت واقعی State Machine (به‌جز
  `pending`)، و نتیجه پرداخت در Callback زرین‌پال؛ `dedupeKey` روی
  (سفارش، وضعیت)/(پرداخت). Referral: ثبت‌نام، واریز پاداش.
- تاریخ‌های فرم اعلان با Time Zone کسب‌وکار (`NOTIFICATION_TIMEZONE`،
  پیش‌فرض Asia/Tehran) تفسیر می‌شوند، نه UTC: شروع = ابتدای روز محلی،
  پایان = انتهای روز محلی (۲۳:۵۹:۵۹.۹۹۹). فرم `YYYY-MM-DD` می‌فرستد (فقط
  فیلد لمس‌شده)؛ `dates.ts` تبدیل می‌کند. **انتشار:** اگر `publishAt` ≤ now
  باشد `now` می‌شود (سرور، در POST و PATCH) تا اعلان برای کاربری که «خواندن
  همه» زده unread بماند. **بعد از زنده شدن** اعلان، `publishAt` به آینده
  منتقل نمی‌شود (۴۲۲) و مقدار گذشته نادیده گرفته می‌شود؛ زمان‌بندی جدید =
  اعلان جدید. اعلان منتشرشده‌ی هنوز زمان‌بندی‌شده آزادانه ویرایش می‌شود.
- تصاویر Rich Text فقط از `https://res.cloudinary.com` (Sanitizer سرور؛
  تگ `img` با منبع دیگر کامل حذف می‌شود).
- متن یادآوری انقضا زمان باقی‌مانده واقعی را نشان می‌دهد (`remaining-time.ts`،
  رو به پایین: «۱۲ ساعت»، «کمتر از یک ساعت»، از ۴۸ ساعت به بعد «N روز»).
  `dedupeKey` = `coupon-expiry:{coupon}:{user}` (بدون ساعت؛ تغییر config
  یادآوری دوم نمی‌سازد).
- محدودیت‌های شناخته‌شده (خارج از Scope): اعلان پرداخت فقط برای Callback
  زرین‌پال (نه کیف پول/دستی)؛ کوپنی که بعداً فعال شود اعلان نمی‌سازد؛
  `GET /notifications/[id]` اعلان را read می‌کند؛ `?page` خارج از محدوده
  پیام «خالی» می‌دهد؛ `countUnread` همه `NotificationRead`های بعد از مبنا
  را می‌خواند؛ تست DB واقعی وجود ندارد.
- تست: فقط Unit/Mocked (Vitest)، بدون زیرساخت DB واقعی. کارهای
  ثبت‌نشده: Push/Email/SMS اعلان **پیاده‌سازی نشد** (خارج از Scope).

**📱 بازطراحی کامل جدول‌های Dashboard برای موبایل (بدون اسکرول
افقی):** طبق درخواست صریح کارفرما («اکثراً با موبایل به داشبورد سر
می‌زنم»)، کامپوننت مرکزی `Table` (`src/components/ui/table.tsx`)
بازطراحی شد به‌جای این‌که هر صفحه جداگانه یک نسخه موبایل بسازد:
- `TableCell` دو Prop جدید گرفت: `label` (عنوان ستون، برای نمایش
  «برچسب: مقدار» روی موبایل) و `mobileVariant`
  (`"title"`/`"actions"`/`"hidden"`/پیش‌فرض `"row"`).
- در `globals.css`، زیر ۶۴۰px (`sm`)، هر `<tr>` با CSS خالص (بدون
  JS/بدون خطر Hydration Mismatch) به یک Card مستقل تبدیل می‌شود؛
  `thead` مخفی می‌شود چون هر مقدار برچسب خودش را کنارش دارد.
  ستون اول هر جدول (`mobileVariant="title"`) به‌صورت سرستون کارت
  نمایش داده می‌شود؛ ستون عملیات (`mobileVariant="actions"`) به یک
  ردیف دکمه در پایین کارت تبدیل می‌شود.
- تمام ۱۱ فایل مصرف‌کننده این کامپوننت (محصولات، سفارش‌ها، کاربران،
  مشتریان، کدهای تخفیف، تخفیف‌ها، شگفت‌انگیزها، جزئیات سفارش/مشتری،
  انتخاب اقلام سفارش، سفارش‌های اخیر Dashboard) به‌روزرسانی شدند —
  همه `min-w-[...]`های اجباری قبلی (که دقیقاً علت اسکرول افقی
  گزارش‌شده بودند) حذف شدند.
- **چرا CSS خالص به‌جای یک کامپوننت Card جداگانه برای موبایل:** یک
  کامپوننت مجزا یعنی دو بار Render کردن هر ردیف (یک نسخه Table، یک
  نسخه Card) که هم دو برابر کد نگه‌داری می‌شود هم خطر ناهماهنگی داده
  بین دو نسخه دارد. روش CSS-Driven یعنی دقیقاً همان JSX/همان داده،
  فقط ظاهرش با Media Query عوض می‌شود — با یک تغییر مکانیکی و کم‌ریسک
  (`label`+`mobileVariant`) در هر فایل، نه بازنویسی کامل هر جدول.

**📱 اصلاحات تکمیلی روی طرح موبایل جدول‌ها (طبق بازخورد مستقیم با
اسکرین‌شات از `/dashboard/users`):**
- **حذف «کانتینر» بیرونی:** یک `TableCard` جدید اضافه شد
  (`src/components/ui/table.tsx`) — دقیقاً مثل `Card` روی دسکتاپ، اما
  روی موبایل بدون حاشیه/پس‌زمینه/گردی (`max-sm:border-0
  max-sm:bg-transparent max-sm:rounded-none`). قبلاً `Card` معمولی
  همه کارت‌های تک‌ردیفی را در یک قاب بزرگ دیگر می‌پیچید که به آن
  «کانتینر» اضافه گفته می‌شد؛ الان فقط خود کارت‌های تک‌ردیفی حاشیه
  دارند. تمام ۷ صفحه لیست اصلی (محصولات، سفارش‌ها، کاربران، مشتریان،
  کدهای تخفیف، تخفیف‌ها، شگفت‌انگیزها) از `Card` به `TableCard`
  مهاجرت کردند.
- **راست‌چین اجباری روی موبایل:** چون کلاس پیش‌فرض `text-center` روی
  `TableCell` برای دسکتاپ لازم بود (نباید عوض می‌شد)، به‌جای حذفش یک
  Override با `text-align: right !important` داخل همان Media Query
  موبایل در `globals.css` اضافه شد — هم سرستون کارت (`title`) هم هر
  ردیف «برچسب: مقدار».
- **چیدمان Grid دو-ستونی ۲:۳ به‌جای Flex `space-between`:** قبلاً
  برچسب راست و مقدار با `justify-content: space-between` به لبه
  مقابل (چپ) چسبانده می‌شد — دقیقاً همان چیزی که در اسکرین‌شات باعث
  می‌شد Badge ها در گوشه دور از برچسبشان بیفتند. حالا هر `<td>` یک
  Grid با `grid-template-columns: 2fr 3fr` و `justify-items: start`
  است؛ ستون برچسب ۲ واحد، ستون مقدار ۳ واحد (روی ۵ واحد فرضی)، و
  مقدار بلافاصله بعد از برچسب می‌آید، نه در لبه مقابل.
- **کل کارت = لینک:** `TableRow` یک Prop اختیاری `href` گرفت؛ اگر
  داده شود، با `useRouter().push(href)` کل ردیف/کارت کلیک‌پذیر
  می‌شود (نه فقط متن عنوان). چون `table.tsx` حالا از هوک React
  استفاده می‌کند، `"use client"` به بالای فایل اضافه شد. دکمه‌های
  عملیات داخل هر ردیف (ویرایش/حذف) و Linkهای داخلی عنوان همگی
  `stopPropagation` صدا می‌زنند تا کلیک رویشان باعث Navigate دوباره
  توسط کل ردیف نشود.
- **اعداد فارسی برای شماره موبایل در همه‌جا:** لیست کاربران، لیست
  مشتریان، صف بررسی درخواست‌های برداشت، و تاریخچه تراکنش کیف پول —
  همه با `toPersianDigits` اصلاح شدند (قبلاً بعضی‌جا با `dir="ltr"` و
  ارقام لاتین نمایش داده می‌شدند).

**📱 اصلاحات تکمیلی دوم روی کارت موبایل محصولات:**
- **قیمت/موجودی هر Variant جداگانه (نه یک عدد تجمیعی):** طبق تصمیم
  صریح کارفرما («کارت جدا برای هر Variant» را رد کرد، «نمایش
  تفکیکی داخل همان کارت» را ترجیح داد). `GET /api/v1/products` حالا
  یک فیلد `variants` هم برمی‌گرداند (`{id, label, price, stock,
  isActive}` به ازای هر Variant) — بدون هیچ Query اضافه، چون
  `unit`/`attributes` از قبل داخل خود سند Product Embed شده‌اند. در
  کارت موبایل، زیر عنوان محصول یک فهرست کوچک از همه Variantها با
  قیمت/موجودی هرکدام نمایش داده می‌شود (`sm:hidden` — فقط موبایل)؛
  ستون‌های قدیمی «Variantها»/«شروع قیمت»/«موجودی» (که اعداد
  تجمیعی بودند) روی موبایل مخفی شدند (`mobileVariant="hidden"`) چون
  دیگر با فهرست تفکیکی جدید تکراری بودند. دسکتاپ بدون تغییر ماند.
- **دکمه‌های ویرایش/حذف واقعی روی موبایل، نه فقط آیکون:** چون همان
  JSX هم برای دسکتاپ (فشرده) هم موبایل (کارت) استفاده می‌شود، هر
  Cell عملیات الان دو نسخه دارد — یکی `hidden sm:flex` (دسکتاپ:
  آیکون کوچک، مثل قبل) و یکی `flex sm:hidden` (موبایل: دو دکمه
  تمام‌عرض با آیکون+متن از کامپوننت مشترک `Button`، `variant="secondary"`
  برای ویرایش و `variant="danger"` برای حذف). این تغییر روی هر ۳
  صفحه‌ای که جفت ویرایش/حذف دارند اعمال شد (محصولات، کدهای تخفیف،
  شگفت‌انگیزها) تا یکدست بماند، نه فقط محصولات.

**🔴 باگ بحرانی رفع‌شده — کل صفحه محصولات Crash می‌کرد (فیلد
`attributes` روی محصولات قدیمی):** درست بعد از اضافه‌شدن فیلد
`variants` به `GET /api/v1/products` (برای نمایش تفکیکی هر Variant
در کارت موبایل)، کل صفحه `/dashboard/products` با «خطایی رخ داد» از
کار افتاد — نه فقط روی موبایل، کل درخواست لیست. علت: کد
`v.attributes.map(...)` را بدون محافظت صدا می‌زد، اما فیلد
`attributes` در Schema با `default: []` تعریف شده — این Default فقط
موقع *ساخت* سند جدید اعمال می‌شود، نه روی سندهای قدیمی‌تری که از قبل
در MongoDB بودند (اگر این فیلد بعداً به Schema اضافه شده باشد).
برای هر محصول قدیمی که این فیلد را نداشت، `.map()` روی `undefined`
یک خطای سرور می‌انداخت — و چون این همه در یک حلقه `Array.map` روی
*تمام* محصولات آن صفحه اجرا می‌شد، یک محصول قدیمی کافی بود تا کل
Response آن صفحه (نه فقط همان محصول) خراب شود. دقیقاً همان الگوی باگ
`role` کاربران قدیمی که قبلاً در `RoleBadge` رفع شد — درسِ کلی: هر
فیلدی که با `default` در Schema تعریف شده اما ممکن است روی سندهای
قدیمی‌تر (پیش از افزودن آن فیلد) در DB واقعی وجود نداشته باشد، باید
همیشه با `?? []`/`?? 0`/مقدار پیش‌فرض مشابه در کد خوانده شود، نه با
فرض اینکه Schema Default تضمین می‌کند مقدار همیشه موجود است.
رفع شد: `(v.attributes ?? [])`، `v.discountPercent ?? 0`،
`v.discountAmount ?? 0`، `v.stock ?? 0`، `v.isActive ?? true`.
همین محافظت به‌صورت پیشگیرانه به تمام نقاط دیگری که مستقیماً
`attributes` را از یک Variant زنده می‌خواندند هم اضافه شد (نه فقط
جایی که همین الان Crash کرده بود): `amazing-offers` API،
`products/[id]` API، `create-order.ts` (سرویس مشترک ایجاد سفارش)،
`order-detail-card.tsx`، و `order-items-picker.tsx` — چون همه این‌ها
دقیقاً همان ریسک را داشتند (فقط هنوز به یک محصول قدیمی بدون این فیلد
برنخورده بودند).

**🔴 باگ بحرانی رفع‌شده — کل صفحه محصولات باز هم Crash می‌کرد
(این‌بار به دلیل واقعاً عمیق‌تر — `category` خراب در DB واقعی):**
بعد از رفع باگ `attributes`، خطای دیگری با همان الگو (یک محصول خراب،
کل لیست را می‌شکند) گزارش شد: `CastError: Cast to ObjectId failed
for value "vegetable"`. یعنی حداقل یک سند Product واقعی در MongoDB
مقدار `category` را به‌صورت رشته متنی `"vegetable"` دارد، نه یک
ObjectId معتبر — به‌احتمال زیاد باقیمانده‌ای از داده تستی اولیه پروژه
(طبق یادداشت این فایل: «Layout reference: persboy.ir (fruit/vegetable
store)» که فقط قرار بود برای الگوی چیدمان استفاده شود، نه داده واقعی).
علت فنی: `Product.paginate(..., { populate: { path: "category" } })`
هنگام Populate کردن، سعی می‌کند شناسه‌های `category` همه نتایج را با
هم به ObjectId تبدیل کند (`Category.find({_id: {$in: [...]}})`)؛
یک رشته نامعتبر در همین آرایه، کل Cast را می‌شکند و **کل درخواست** را
Crash می‌کند، نه فقط همان یک محصول.
**رفع ساختاری (نه فقط پاک‌کردن آن یک رکورد خراب):** یک تابع مشترک
جدید ساخته شد — `src/lib/products/resolve-categories.ts`
(`resolveProductCategories`) — که به‌جای `populate()`، ابتدا فقط
شناسه‌های *واقعاً معتبر* ObjectId را جدا می‌کند، فقط همان‌ها را از
Category می‌خواند، و برای هر محصول Category را دستی وصل می‌کند؛ یک
شناسه خراب فقط باعث می‌شود همان محصول `category: null` نشان داده
شود، نه اینکه کل لیست از کار بیفتد. این جایگزین `populate("category")`
در هر ۳ Route‌ای شد که این کار را می‌کردند: `GET /api/v1/products`،
`GET /api/v1/products/latest`، `GET /api/v1/products/best-discounts`
(بقیه Routeهای Storefront مثل `best-selling`/`amazing-offers` قبلاً
از Aggregation `$lookup` استفاده می‌کردند که اصلاً چنین Castی انجام
نمی‌دهد، پس در معرض این باگ نبودند).
**⚠️ نکته باقی‌مانده:** خود رکورد خراب (`category: "vegetable"`) در
DB واقعی هنوز پاک نشده — با این رفع، دیگر آن محصول باعث Crash نمی‌شود
اما در لیست‌ها با «بدون دسته‌بندی» (`category: null`) نمایش داده
می‌شود. برای پاک‌سازی خود داده، باید مستقیماً به MongoDB متصل شد (که
این Session به آن دسترسی ندارد)؛ اگر کاربر بخواهد، می‌توان یک
Script/Endpoint یک‌بارمصرف برای پیدا/اصلاح این‌گونه رکوردها نوشت.
**درس کلی‌تر:** هر Route‌ای که `populate()` روی یک فیلد Reference
انجام می‌دهد، در برابر داده خراب/قدیمی در همان فیلد آسیب‌پذیر است؛
برای فیلدهایی که ریسک داده خراب دارند (به‌خصوص در پروژه‌هایی با
سابقه داده تستی دستی)، Resolve دستی با فیلتر `isValidObjectId` امن‌تر
از تکیه بر Populate خام Mongoose است.

**🔴 باگ بحرانی رفع‌شده — Environment Variables در باندل Client:**
`src/lib/neshan/config.ts` (مصرف‌شده توسط کامپوننت Client
`NeshanMapPicker`) به‌اشتباه `env` را از `@/config/env` Import
می‌کرد. چون آن فایل کل Schema اعتبارسنجی متغیرهای *سرور* (شامل
`MONGODB_URI`, `AUTH_SECRET`, `CLOUDINARY_API_SECRET` و...) را هم در
بر دارد، این Import کل آن منطق را داخل باندل جاوااسکریپت مرورگر
می‌برد. در مرورگر `process.env` یک Object واقعی نیست (Next.js فقط
ارجاع‌های *مستقیم* مثل `process.env.NEXT_PUBLIC_X` را زمان Build
جایگزین می‌کند، نه یک خواندن کلی از `process.env`)، پس اعتبارسنجی
همیشه با «همه فیلدها undefined» شکست می‌خورد — این دقیقاً همان خطای
«Invalid environment variables» بود که در `/dashboard/orders/new`
دیده شد؛ **هیچ ربطی به تنظیمات Vercel نداشت.**
رفع شد: `neshan/config.ts` اکنون مستقیماً `process.env.NEXT_PUBLIC_NESHAN_API_KEY`
(یک ارجاع ادبی مستقیم، قابل Inline شدن توسط Next.js) می‌خواند، نه از
طریق ماژول مشترک `env.ts`. تأیید شد با بررسی مستقیم خروجی Build که
دیگر هیچ اثری از Secretهای سرور در باندل Client نیست.
**درس گرفته‌شده برای آینده:** هر فایلی که قرار است از یک کامپوننت
`"use client"` مصرف شود، هرگز نباید از `@/config/env` (که کل
Secretهای سرور را هم دارد) Import کند — حتی برای خواندن یک متغیر
`NEXT_PUBLIC_*`. باید مستقیم از `process.env.NEXT_PUBLIC_X` خواند.

| مرحله | تصمیم | دلیل |
|---|---|---|
| Social Links | `GET /api/v1/social-links` بدون `requireApiUser` (اولین Route عمومی پروژه) | Storefront آینده (فوتر) و Dashboard هر دو باید بتوانند بدون Session این را بخوانند؛ داده حساسیتی ندارد که نیاز به Auth داشته باشد |
| Social Links | ثابت `SOCIAL_PLATFORMS` به‌جای فیلد جدا برای هر شبکه در Schema | افزودن شبکه اجتماعی جدید (بند صریح سند Audit) باید فقط یک خط باشد، نه تغییر Schema/Route/UI هر بار |
| Province/City Import | Validation در تابع خالص جدا از Upsert در Mongo | امکان Unit Test کامل منطق تشخیص خطا/Duplicate بدون نیاز به DB واقعی یا فایل Excel واقعی |
| Province/City Import | تلاش برای Transaction با Fallback خودکار به غیر-Transactional | طبق سند («در صورت امکان») — روی Atlas (Replica Set) واقعی Transactional اجرا می‌شود؛ در محیط توسعه محلی (Standalone) کار متوقف نمی‌شود |
| Province/City API | `GET /api/v1/provinces` و `GET /api/v1/cities` بدون Auth | هم Dashboard هم Storefront آینده باید بتوانند این Dropdownها را بدون Session بخوانند |
| Neshan API Key | `NEXT_PUBLIC_NESHAN_API_KEY` (Client-side)، نه یک متغیر Server-only | ویجت نقشه ذاتاً در مرورگر Tile می‌گیرد؛ Proxy کردن هر Tile از سرور غیرعملی است (تأخیر/هزینه). مدل امنیتی Neshan دقیقاً برای همین با محدودیت Domain/Referrer در پنل طراحی شده، نه مخفی نگه‌داشتن Key |
| Address | یک Model `Address` مستقل ساخته نشد؛ فقط `Order.shippingAddress` با دو فیلد اختیاری Lat/Lng گسترش یافت | چون هنوز هیچ Address Book مستقلی (چند آدرس ذخیره‌شده per مشتری) در Scope نبود؛ ساخت یک Model زودتر از نیاز واقعی‌اش فقط پیچیدگی بی‌فایده اضافه می‌کرد — طبق قانون «از ایجاد Duplicate/Premature Abstraction خودداری کن» |
| Reverse Geocoding | **(منسوخ 2026-12-24: حالا از سرور، بخش ۲)** مستقیماً از Client به `api.neshan.org` (نه از طریق Backend Proxy) | همان Key عمومی (Client-side) از قبل در دسترس مرورگر است؛ یک Proxy اضافه فقط یک Round-trip بی‌فایده به سرور خودمان اضافه می‌کرد بدون افزایش امنیت واقعی |
| Best-Discounts API | محاسبه درصد تخفیف مؤثر در Application، نه در Mongo Aggregation | تخفیف می‌تواند Percent یا Amount ثابت باشد؛ محاسبه دقیق «درصد مؤثر» به فرمول `computeFinalPrice` نیاز دارد که تکرارش در Aggregation Pipeline باعث Duplicate منطق و شکنندگی می‌شود |
| Best-Selling API | معیار در ثابت `EXCLUDED_STATUSES` (فقط `cancelled`/`returned` مستثنی) | سند صراحتاً خواسته «معیار باید مشخص و قابل توسعه باشد» — تغییر معیار در آینده (مثلاً بازه زمانی) فقط یک تغییر کوچک است |
| Cart | فقط Authenticated (بدون Guest Cart) | سیستم OTP از قبل برای هر شماره موبایل کار می‌کند (نقش پیش‌فرض `customer`)؛ توضیح کامل مسیر افزودن Guest در آینده در بخش Completed Features |
| Cart | `requireAuthenticatedUser` جدید به‌جای `requireApiUser` | نقش `customer` هیچ Permission ای در RBAC ندارد (RBAC فقط برای Dashboard طراحی شده بود)؛ Cart نیاز به «فقط Login باشد» دارد نه یک Permission خاص |
| Cart | بدون Inventory Reservation | دستور صریح سند: «صرفاً موجودی را رزرو نکن مگر معماری صراحتاً Reservation داشته باشد» — موجودی فقط لحظه Add/Update چک می‌شود |
| Cart Coupon | فقط ارجاع (`coupon`, `code`) Persist می‌شود، نه مبلغ تخفیف | مبلغ تخفیف باید هر بار از cartTotal تازه محاسبه شود، دقیقاً مثل قیمت هر Item |
| Cart Coupon | اعمال کد تخفیف روی Cart هرگز `usedCount`/`CouponRedemption` را تغییر نمی‌دهد | «استفاده واقعی» فقط لحظه ثبت سفارش واقعی است؛ وگرنه سبدهای رهاشده ظرفیت کد را هدر می‌دادند |
| Amazing Offer در Cart | فعلاً اعمال نشد | نحوه تعامل آن با تخفیف Variant/Coupon (اولویت/Exclusive) هنوز تصمیم‌گیری نشده؛ نیازمند تأیید جداگانه |
| Wallet | نسخه ساده (فقط تعدیل دستی ادمین، بدون درگاه پرداخت) | تصمیم صریح کارفرما — ساخت درگاه/Top-up خودکار توسط مشتری یک تصمیم/Task کاملاً جداست |
| Wallet Adjustment | Atomic با `findOneAndUpdate`+`$inc` (شرط موجودی کافی داخل خود Query) | تنها راه تضمینی جلوگیری از Race Condition بین دو تعدیل هم‌زمان روی یک کیف پول؛ چک جدا قبل از نوشتن هرگز کافی نیست |
| Wallet در Cart | ساخته نشد | Wallet به‌عنوان یک زیرسیستم کامل اصلاً وجود ندارد (طبق خود Phase 1 Audit)؛ ساختار عددی فعلی Cart مانع Payment Split آینده نیست، اما ساخت خود Wallet نیازمند تصمیم/تأیید جداگانه است |


| مرحله | تصمیم | دلیل |
|---|---|---|
| Bootstrap | TypeScript (نه JavaScript) | تأکید صریح کاربر + بند ۷ Master Prompt |
| Bootstrap | Auth.js کنار گذاشته شد، Session سفارشی با jose | Flow ساده Mobile+OTP، پرهیز از Over-engineering |
| Bootstrap | فقط ۴ وزن فونت رجیستر شد | کاهش حجم Bundle |
| Bootstrap | Repo موجود (mohamadpersboy/cms) که قبلاً Reset شده بود دوباره استفاده شد | درخواست قبلی کاربر |
| Bootstrap | Payment Gateway هنوز انتخاب نشده؛ معماری Provider-Agnostic | تصمیم گیت‌وی به بعد موکول شد |
| Bootstrap | Claude مستقیماً Git را مدیریت می‌کند | تصمیم صریح کاربر - Vercel مستقیم به GitHub وصل است |
| Dashboard Backend | متد Pattern/Verify sms.ir (نه Bulk) با Template ID `963650` | توصیه خود sms.ir برای OTP: اولویت بالا، حتی برای کاربران مسدودکننده تبلیغات هم می‌رسد |
| Dashboard Backend | اولین Super Admin با insert روی Unique Index | ساده و قطعاً Atomic؛ خطای Duplicate-Key رقابت را حل می‌کند |
| Dashboard Backend | NEXT_PUBLIC_APP_URL از VERCEL_URL خودکار استخراج می‌شود اگر ست نشده | رفع خطای Build "Invalid URL"؛ هر Preview آدرس متفاوت دارد |
| Categories | ترتیب Feature از Products به Categories تغییر کرد | Product.category اجباری و وابسته به Category است |
| Categories | Validation عمق ۲ سطح در یک Helper مستقل (`category-depth.ts`) نه در Mongoose Middleware | تایپ‌های Mongoose Middleware با async/this ناسازگار بودند؛ Helper ساده‌تر و قابل تست‌تر است |
| بعد از Categories UI | Push مستقیم روی main، بدون Branch/Approval جدا | تصمیم صریح کاربر - هزینه پیامک هر بار تست |
| Products | قیمت/تخفیف در سطح Variant، نه Product | هر Variant واحد فروش و قیمت متفاوت دارد (بند ۲۱)؛ تکرار فیلد قیمت در دو سطح منبع خطا می‌شد |
| Products | Amazing Offer (با startAt/endAt) به Feature جدا موکول شد، اینجا فقط discountPercent/discountAmount ساده در Variant | طبق ترتیب Master Prompt، Amazing Offer یک Feature مستقل با منطق Countdown/Expiry خودش است |
| Products | آپلود تصویر با Cloudinary Signed Upload (نه Unsigned Preset) | امضا سمت Server تولید می‌شود (Secret هرگز به Client نمی‌رسد)، ولی نیازی به ساخت Upload Preset در پنل Cloudinary هم نیست |
| Products | Cropper با react-easy-crop، نسبت ثابت ۳:۴ | الزام صریح بند ۴۲ Master Prompt |
| Products | حذف محصول = Soft Delete، تصاویر Cloudinary پاک نمی‌شوند | امکان Restore بدون از دست دادن تصاویر؛ پاک‌سازی دائمی Cloudinary یک اقدام مدیریتی جدا و ساخته‌نشده است |
| بعد از Products | `<select>` بومی HTML با `Combobox` سفارشی (`src/components/ui/combobox.tsx`) جایگزین شد در همه‌جا (دسته‌بندی، نقش، وضعیت) | بازخورد کاربر: `<select>` بومی روی موبایل یه Overlay تمام‌صفحه با همه گزینه‌ها باز می‌کند که با تعداد گزینه زیاد آزاردهنده است؛ Combobox جدید در همان صفحه باز می‌شود و برای بیش از ۶ گزینه جستجو هم دارد |
| بعد از Products | دکمه حذف به لیست محصولات اضافه شد | اشتباه/فراموشی در تحویل قبلی — API حذف (Soft Delete) از قبل آماده بود ولی دکمه UI نداشت |
| Colors | یک Model مستقل `Color` (نه بخشی از Category/Product) | رنگ یک مفهوم مستقل با ساختار خودش (نام+Hex) است که در آینده هم فقط به Variant محدود نمی‌ماند |
| Colors | هر Variant حداکثر **یک** `colorId` (نه آرایه) | هر Variant معادل یک SKU/ترکیب مشخص است؛ چند رنگ روی یک Variant یعنی موجودی/قیمت معلوم نیست مال کدام رنگ است — برای رنگ‌های مختلف باید Variant جدا ساخت |
| Colors | حذف رنگِ درحال‌استفاده مسدود می‌شود (نه Cascade روی Variantها) | حذف خاموش رنگ از Variantهای موجود می‌توانست داده گمراه‌کننده (Variant بدون رنگ که قبلاً رنگ داشت) بسازد |
| Colors | صفحه مدیریت زیرمجموعه Settings (`/dashboard/settings/colors`) | درخواست صریح کاربر؛ Settings هم برای اولین‌بار در این مرحله فعال شد |
| Orders | سفارش دستی از Dashboard (نه Checkout واقعی) | چون Storefront/Checkout هنوز ساخته نشده؛ فروشگاه فرش عملاً سفارش تلفنی هم زیاد دارد، پس این UI به‌خودی‌خود مفید است، نه صرفاً Placeholder |
| Orders | هر Item سفارش یک Snapshot کامل است (نه فقط productId/variantId) | اگر بعداً قیمت یا عنوان محصول عوض شود، سفارش‌های ثبت‌شده قبلی نباید تغییر کنند — تاریخچه مالی باید Immutable باشد |
| Orders | Payment مستقل (بند ۳۱) هنوز ساخته نشده؛ فعلاً فیلدهای پرداخت مستقیم روی Order هستند | چون Gateway واقعی هنوز انتخاب نشده (تصمیم Bootstrap)؛ وقتی انتخاب شد، Payment از Order جدا می‌شود بدون Breaking Change در Schema فعلی (فیلدهای فعلی به‌عنوان Snapshot باقی می‌مانند) |
| Orders | State Machine وضعیت با یک Map انتقال مجاز (`order-status.ts`)، نه enum ساده با هر تغییر آزاد | جلوگیری از پرش وضعیت غیرمنطقی (مثلاً pending مستقیم به delivered)؛ الگو مشابه `category-depth.ts`: تابع مستقل، قابل تست، هم در UI هم API استفاده می‌شود |
| Orders | لغو/مرجوعی سفارش، موجودی Variant را خودکار برمی‌گرداند | جلوگیری از قفل‌شدن دائمی موجودی روی سفارش‌های لغوشده |
| بعد از Orders | یک Table primitive مشترک (`src/components/ui/table.tsx`) ساخته و همه ۶ جدول پروژه با آن بازنویسی شد | باگ گزارش‌شده: Header با Center پیش‌فرض مرورگر (`th`) نمایش داده می‌شد ولی `td` از تراز RTL ارث می‌برد (راست) — ناهماهنگ؛ به‌جای اصلاح تک‌تک، یک Component مشترک ساخته شد تا جدول‌های بعدی هم خودکار هماهنگ بمانند |
| بعد از Orders | آدرس ارسال به فرمت برچسب‌دار (تحویل‌گیرنده/شماره تماس/استان+شهر/آدرس/کدپستی) تغییر کرد؛ `dir="ltr"` از نمایش شماره تلفن‌ها (نه Inputها) حذف شد | خوانایی بهتر + رفع باگ گزارش‌شده: `dir="ltr"` روی یک `<p>` تمام‌عرض باعث می‌شد کل خط به چپ بچسبد؛ اعداد لاتین داخل متن RTL بدون نیاز به override جهت درست نمایش داده می‌شوند (رفتار استاندارد Bidi) |
| بعد از Orders | تاریخچه کامل تغییر وضعیت سفارش (`statusHistory[]`) + یادداشت اختیاری هر تغییر + پیامک اطلاع‌رسانی خودکار (Bulk، نه Pattern) | درخواست صریح کاربر؛ هر سه با هم اضافه شدند تا معلق نماند |
| بعد از Orders | پیامک وضعیت سفارش Best-effort است (خطای ارسال، درخواست اصلی را Fail نمی‌کند) | یک مشکل موقت sms.ir نباید مانع ثبت/تغییر وضعیت سفارش واقعی در دیتابیس شود |
| بعد از Colors | مدت Session از ۳۰ به ۹۰ روز افزایش یافت | درخواست کاربر برای کاهش دفعات Login با هزینه پیامک — هرچند علت اصلی شکایت احتمالاً تعویض Domain بین Deploymentهای مختلف Vercel است، نه انقضای Session (مستند در Known Issues) |
| بعد از Colors | کلیک بیرون از پاپ‌اپ خروج (User Menu) حالا آن را می‌بندد | باگ گزارش‌شده توسط کاربر — Combobox از اول این رفتار را داشت ولی User Menu نداشت؛ رفع با همان الگوی Click-Outside |
| Amazing Offers | مدل `AmazingOffer` مستقل بدون Snapshot از محصول | برخلاف Order، این یک Overlay تبلیغاتی زنده است؛ باید همیشه قیمت/عنوان فعلی محصول را نشان دهد نه لحظه ساخت |
| Amazing Offers | `variantId` بدون Ref مستقل (فقط ObjectId ساده) | Variant یک زیرسند داخل `Product.variants` است، نه یک Collection جدا؛ تطبیق با جستجوی دستی درون آرایه Variantها (همان الگوی `colorId` روی Variant) |
| Amazing Offers | وضعیت (فعال/زمان‌بندی‌شده/منقضی/متوقف‌شده) هرگز در DB ذخیره نمی‌شود، همیشه محاسبه‌شده از `isActive` + `startAt`/`endAt` | بند ۲۵: «از ذخیره کردن وضعیت‌های محاسباتی به شکل ناسازگار خودداری کن»؛ الگو مشابه `canTransitionOrderStatus` — یک Helper مستقل، هم API هم UI از همان استفاده می‌کنند |
| Amazing Offers | ساخت Offer جدید روی Variantی که از قبل Offer فعال/زمان‌بندی‌شده دارد مسدود می‌شود | جلوگیری از دو تخفیف شگفت‌انگیز همپوشان روی یک Variant که قیمت نهایی را مبهم می‌کرد |
| Discounts | صفحه `/dashboard/discounts` فقط خواندنی است؛ ویرایش واقعی تخفیف در فرم محصول (سطح Variant) باقی می‌ماند | آن فیلدها (`discountPercent`/`discountAmount`) از قبل در Products ساخته شده بودند؛ ساخت مسیر نوشتن دوم برای همان داده، دو منبع حقیقت می‌ساخت |
| Customers | بدون مدل جدا — همان `User` با `role=customer`، لیست/جزئیات از طریق Aggregation با `orders` ($lookup) | Customer از ابتدا در User model جای گرفته بود (اولین کاربر Super Admin، بقیه پیش‌فرض Customer)؛ مدل جدا داده را دوپاره می‌کرد بدون فایده معماری |
| Customers | صفحه Customers فقط خواندنی (بدون تغییر نقش/فعال‌سازی) — لینک به همان صفحه Users موجود | آن قابلیت از قبل در User Management ساخته شده بود؛ تکرارش هم دو مسیر نوشتن برای یک داده می‌ساخت هم Authorization را دو جا نگه می‌داشت |
| Customers | `totalSpent` فقط از سفارش‌های واقعاً برگردانده‌شده (حداکثر ۲۰ سفارش اخیر) جمع می‌شود، با پرچم `partialTotalSpent` به UI | جمع زدن روی کل تاریخچه سفارش یک مشتری پرمعامله در API لیست هزینه محاسباتی داشت؛ عدد ناقص با برچسب صادقانه بهتر از عدد کامل ولی کند یا گمراه‌کننده بدون برچسب است |
| Payment | زرین‌پال انتخاب شد (رایج‌ترین درگاه ایرانی، مستندات API v4 پایدار) — راه‌اندازی فعلاً با Sandbox، تصمیم صریح کاربر بود | Merchant ID واقعی فقط بعد از احراز هویت کسب‌وکار صادر می‌شود؛ کد از اول برای سوییچ بدون تغییر طراحی شد (`ZARINPAL_MODE`) |
| Payment | مسیر Callback (`/api/v1/payments/callback`) عمداً بدون Auth Guard | مرورگری که به این مسیر می‌رسد مرورگر مشتری است، نه یک Session داشبورد؛ تنها مرجع اعتماد پاسخ Verify سمت سرور زرین‌پال است، نه هویت درخواست‌کننده |
| Payment | مبلغ Verify همیشه از `Payment.amount` ذخیره‌شده خوانده می‌شود، هرگز از Query String Callback | Query String کاملاً در اختیار مرورگر کاربر است؛ اعتماد به آن برای مبلغ یعنی امکان دستکاری مبلغ پرداختی توسط خود کاربر |
| Payment | موفقیت Callback باعث تغییر خودکار `Order.status` نمی‌شود | Order State Machine (`order-status.ts`) قرار بود یک تصمیم آگاهانه و Auditable ادمین بماند؛ آمیختن آن با یک Side Effect خودکار Webhook-مانند این ضمانت را می‌شکست — کارمند با دیدن پرداخت موفق در پنل، خودش وضعیت را عوض می‌کند |
| Payment | برای هر Order چند رکورد `Payment` مجاز است، ولی یک لینک `pending`/`processing` باز، به‌جای رکورد جدید بازگردانده می‌شود | جلوگیری از تکثیر Authorityهای زرین‌پال برای یک تلاش پرداخت که کارمند چندبار روی دکمه زده |
| Coupon (§41) | **Coupon و Automatic Payment Reward متقابلاً منحصر به فردند — تصمیم صریح کاربر.** هرکدام اول اعمال شود مانع دیگری می‌شود؛ چون هر دو در یک درخواست ساخت سفارش ارزیابی می‌شوند، Coupon همیشه «اول اعمال‌شده» تلقی می‌شود (اقدام آگاهانه) و Reward خودکار (اقدام غیرفعال) را بلوک می‌کند | مطابق یکی از ۴ سیاست مطرح‌شده در بند ۴۱؛ کاربر این گزینه را به‌جای ترکیب یا اولویت زنجیره‌ای انتخاب کرد |
| Coupon | `Order Eligible Amount` برای هم Coupon هم Payment Reward همیشه `subtotal` است (جمع اقلام)، نه `totalAmount` شامل هزینه ارسال | هزینه ارسال یک هزینه واقعی تحویل است نه بخشی از ارزش خرید؛ تخفیف روی آن اعمال نمی‌شود، مطابق تفسیر رایج «Order Eligible Amount» در بند ۲۹ |
| Coupon | Coupon Entity کاملاً مستقل با Model و API خودش، نه فیلد داخل Product/Order | تأکید صریح بند ۲۵؛ همچنین امکان گزارش‌گیری/مدیریت مستقل کدهای تخفیف بدون وابستگی به یک سفارش یا محصول خاص |
| Coupon | رزرو ظرفیت Coupon (`usedCount`) قبل از کسر موجودی Variant انجام می‌شود، نه بعد | اگر ظرفیت Coupon تمام شده باشد، سفارش اصلاً نباید موجودی را دست بزند؛ رد سریع بدون هیچ Side Effect بهتر از رد دیرهنگام بعد از یک تغییر قابل Rollback است |
| Coupon | حذف یک Coupon، سفارش‌های قبلی را دست‌نخورده می‌گذارد (Snapshot در `Order.discount`) ولی رکوردهای `CouponRedemption` را حذف نمی‌کند | تاریخچه مصرف (چه کسی، کِی) حتی بعد از حذف تعریف Coupon ارزش Audit دارد؛ فقط رفرنس `coupon` در آن رکوردها ممکن است در آینده Dangling شود که هرگز بدون بررسی وجود Dereference نمی‌شود |
| Storefront مرحله ۱ | Token های رنگی Storefront (`--sf-*`) کاملاً جدا از Dashboard، Scope‌شده با کلاس `.storefront` | Dashboard Token های Indigo را طبق «Do Not Change» دست‌نخورده نگه می‌دارد؛ دو Surface مشتری/ادمین هویت بصری متفاوت دارند |
| Storefront مرحله ۱ | `src/app/page.tsx` قدیمی (صفحه Placeholder «در حال ساخت») حذف و با `(storefront)/page.tsx` جایگزین شد | Route Group `(storefront)` هم به مسیر `/` نگاشت می‌شود؛ Next.js اجازه دو `page.tsx` هم‌مسیر را نمی‌دهد |
| Storefront مرحله ۱ | بج سبد خرید در Header فقط وقتی تعداد بزرگ‌تر از صفر باشد نمایش داده می‌شود؛ فعلاً همیشه ۰ (Cart هنوز نساخته شده) | بند ۵۲: هرگز عدد ساختگی سبد نشان داده نشود؛ صفر یک عدد واقعی و صادقانه است، نه Placeholder |
| Discount Settings | یک Singleton با `_id` ثابت به‌جای یک Collection عمومی Key-Value | فقط یک تنظیم با ۴ فیلد مرتبط هست؛ یک Document اختصاصی و Type-safe از یک الگوی Generic-تر برای این مورد ساده‌تر و امن‌تر است |
| Coupon UI | تاریخ شروع/انقضای Coupon با `JalaliDatePicker` سفارشی (سه Combobox روز/ماه/سال) پیاده‌سازی شد، نه یک Library آماده مثل `react-multi-date-picker` | نیاز فقط به انتخاب روز/ماه/سال بدون زمان بود؛ یک Component کوچک و کاملاً هم‌سو با Design Token های پروژه از اضافه‌کردن یک Dependency سنگین‌تر با ظاهر پیش‌فرض خودش ساده‌تر و سازگارتر بود |
| Coupon UI | تبدیل شمسی↔میلادی با `jalaali-js` (بدون UI/React) به‌جای یک پکیج Date-Picker همه‌کاره | جداسازی منطق تبدیل (تست‌پذیر، بدون DOM) از UI انتخاب تاریخ؛ سازگار با اصل «هر تکنولوژی باید دلیل داشته باشد» در بند ۷۹ |
| Coupon Code Generator | کد پیشنهادی همیشه از طریق `/api/v1/coupons/check-code` بررسی در‌دسترس بودن می‌شود، حتی برای پیشنهاد خودکار اول | جلوگیری از برخورد کد تکراری در همان لحظه پیشنهاد؛ اگر بررسی شبکه شکست بخورد، همچنان یک پیشنهاد برمی‌گرداند و اعتبارسنجی نهایی حین ثبت (۴۰۹) تضمین صحت می‌کند |
| Jalali Dates | دو Helper مجزا برای تبدیل شمسی: یکی لنگر UTC نیمه‌شب (Coupon — فقط «روز» مهم است)، یکی لنگر Local Time (Amazing Offer — لحظه دقیق Countdown مهم است) | اگر این دو در یک تابع ادغام می‌شدند، یکی از دو Use Case حتماً با Off-by-one-day یا جابه‌جایی ساعت اشتباه محاسبه می‌شد؛ نگه‌داشتن جدا آن‌ها خواناتر و مطمئن‌تر است |
| Activity Log | بدون API ویرایش یا حذف — فقط `POST` داخلی از طریق `logActivity()` و یک `GET` فقط‌خواندنی برای Dashboard | یک Audit Trail که قابل ویرایش باشد اصلاً Audit Trail نیست؛ نبود مسیر Update/Delete یک تصمیم امنیتی است نه صرفاً کمبود Feature |
| Activity Log | `actorName` در لحظه ثبت Snapshot می‌شود، نه با `populate` از User در لحظه نمایش خوانده می‌شود | یک لاگ باید همیشه بازتاب همان لحظه‌ای باشد که رویداد رخ داد؛ اگر کاربر بعداً تغییر نام داد یا حذف شد، لاگ‌های قدیمی نباید عقب‌گرد کنند یا خالی نمایش داده شوند |
| Activity Log | فقط رویدادهای صریحاً «حساس» طبق مثال‌های بند ۵۳ (نقش/وضعیت کاربر، وضعیت سفارش) به‌علاوه رویدادهای معادل در Featureهای بعدی (Coupon، Discount Settings، Amazing Offer) ثبت می‌شوند — نه هر Read/Write ساده مثل ساخت محصول یا رنگ | بند ۵۳ صراحتاً اجازه نسخه Minimal می‌دهد؛ ثبت همه‌چیز حجم لاگ را بی‌فایده زیاد می‌کرد بدون افزایش واقعی در قابلیت Audit برای عملیات واقعاً حساس |

| Category Page | صفحه لیست محصولات مستقیماً روی Model کار می‌کند (Server Component)، نه یک API عمومی `/api/v1/storefront/products` جدید | دقیقاً هم‌الگو با Homepage/Product Detail (که هردو مستقیماً DB می‌خوانند)؛ ساخت یک API موازی صرفاً برای همین صفحه، بدون مصرف‌کننده دومی (مثلاً اپ موبایل)، نقض «از ایجاد ساختار موازی خودداری کن» بود |
| Category Page | مسیر ثابت `/categories/all` به‌عنوان یک شبه‌دسته «همه محصولات» — جستجو/فیلتر بالای صفحه اصلی `/categories` (بند ۱ درخواست) به همین مسیر می‌رود | ساخت یک صفحه/معماری جدا برای «جستجوی سراسری» دوباره‌کاری کامل زیرساخت فیلتر/Grid/Pagination می‌بود؛ `getCategoryProducts`/`getCategoryFacets` با `categoryIds: null` از قبل از این حالت پشتیبانی می‌کردند |
| Category Page | فیلتر «بازه قیمت» روی `variants.price` خام اعمال می‌شود (نه قیمت نهایی بعد از تخفیف)؛ اما مرتب‌سازی ارزان‌ترین/گران‌ترین از قیمت نهایی واقعی استفاده می‌کند | محاسبه صحیح بازه قیمت با تخفیف نیازمند `$expr` پیچیده‌تر در فیلتر Mongo بود؛ برای مرتب‌سازی همان محاسبه ($map/$min) از قبل لازم بود پس رایگان اضافه شد، اما برای فیلتر فعلاً به‌عنوان محدودیت شناخته‌شده مستند شد نه پیاده‌سازی کامل |
| Category Page | فیلترهای ویژگی Variant (اندازه/شانه/تراکم/...) کاملاً پویا از `Product.variants[].attributes` واقعی استخراج می‌شوند (Aggregation Facet)، نه یک لیست Hard-code‌شده | این ویژگی‌ها در Schema پروژه از ابتدا Key-Value آزاد بودند (نه فیلد ثابت)؛ Hard-code کردن اسم چند ویژگی، محصولات با ویژگی متفاوت را از فیلتر می‌انداخت |
| Category Page | Drawer فیلتر موبایل بدون Drag-to-Dismiss (فقط دکمه بستن/Backdrop) | ساده‌سازی آگاهانه برای تحویل سریع‌تر؛ الگوی `bottom-sheet-math.ts` (Drag) از قبل در پروژه هست و در صورت درخواست کارفرما قابل افزودن است |
| Category Page | `CategoryFilterBar` (Toolbar+Drawer موبایل) و `CategoryFilterSidebar` (دسکتاپ) دو Component جدا هستند که هر دو از یک Hook مشترک (`useCategoryFilterActions`) برای خواندن/نوشتن Query String استفاده می‌کنند، نه یک Component واحد با State مشترک React | هر دو مستقیماً از `useSearchParams`/`router.push` خودشان می‌خوانند/می‌نویسند؛ منبع واحد حقیقت خودِ URL است، پس نیازی به بالا‌بردن State مشترک بین دو ناحیه از Layout که هیچ‌وقت هم‌زمان تعاملی نیستند (یکی موبایل، یکی دسکتاپ) نبود |
| Category Page | Grid محصولات همیشه دو ستون است (هم موبایل هم دسکتاپ)، نه ۳-۴ ستون در دسکتاپ | مطابق دقیق نمودار ASCII و متن صریح درخواست («در Desktop... دو ستون محصول») |

## 14. Known Issues

- **رفع شد — پاپ‌آپ «ثبت دریافت وجه» خودش اسکرول نمی‌شد (پنجرهٔ اصلی
  پشت آن اسکرول می‌شد و بخشی از بالای فرم دیده نمی‌شد):** الگوی این
  Modal با بقیهٔ Modalهای طولانی پروژه (مثلاً `banner-form-modal.tsx`،
  `brand-form-modal.tsx`) فرق داشت — `overflow-y-auto` روی خودِ Overlay
  بیرونی (`fixed inset-0`) گذاشته بود و پنل داخلی سقف ارتفاع نداشت.
  **الگوی درست و همیشگی پروژه:** Overlay بیرونی فقط `p-4` (بدون
  Overflow)، و اسکرول/سقف ارتفاع روی خودِ پنل/فرم داخلی:
  `max-h-[90vh] ... overflow-y-auto`. هر Modal جدید یا طولانی باید از
  همین الگو پیروی کند، نه از الگوی قدیمیِ `manual-payments-panel.tsx`.

- **رفع شد — همین باگِ «نام دیده نمی‌شود روی موبایل» در `BannersManager`
  هم عیناً وجود داشت (کپی از الگوی `BrandsManager` بود):** دقیقاً همان
  اصلاح (Flex Row به `flex-wrap`، بلوک تصویر+عنوان با `basis-full`
  خط اختصاصی خودش را می‌گیرد) روی `banners-manager.tsx` هم اعمال شد.

- **رفع شد — نام برند در لیست موبایل صفحهٔ Brands اصلاً دیده نمی‌شد
  (وقتی تصویر آپلود نشده، تشخیص برند ممکن نبود):** ردیف `<li>` یک
  Flex Row تک‌خطی بود با تعداد زیادی کنترل ثابت‌عرض (بج‌ها، دکمه‌های
  بالا/پایین/فعال‌سازی/ویرایش)؛ چون فقط بلوک نام/اسلاگ `min-w-0` داشت،
  در رقابت فضا روی موبایل به عرض صفر فشرده می‌شد. راه‌حل: ردیف به
  `flex-wrap` تغییر کرد و بلوک «تصویر + نام/اسلاگ» با `basis-full` روی
  موبایل خط مستقل خودش را می‌گیرد (همیشه کامل دیده می‌شود)، و بج‌ها/
  اکشن‌ها روی خط بعدی می‌شکنند؛ از `sm` به بالا دوباره یک‌خطی می‌شوند.

- **رفع شد — چهار باگ UI صفحه جزئیات سفارش/ثبت پرداخت (چک، Date
  Picker، دکمه، اقلام سفارش):**
  - **حاشیه دوتایی/گوشه‌گرد روی اقلام سفارش (موبایل):** چون Table
    مستقیماً داخل یک `Card` با حاشیه خودش قرار داشت (نه `TableCard`)،
    استایل موبایلِ هر `<tr>` (`.responsive-table tr` — حاشیه + گوشه‌گرد
    مستقل) روی حاشیهٔ Card سوار می‌شد. راه‌حل: پراپ `flat` روی
    `Table` (کلاس `.responsive-table--flat` در `globals.css`) که
    حاشیه/گوشه‌گرد/پس‌زمینه هر ردیف را حذف می‌کند و فقط یک خط جداکننده
    پایین می‌گذارد — ردیف‌ها به‌جای کارت جدا، مثل یک لیست به‌هم‌پیوسته
    دیده می‌شوند. **قاعده کلی:** هر `Table`ی که از قبل داخل یک `Card`
    معمولی (نه `TableCard`) قرار می‌گیرد باید `flat` بگیرد.
  - **دکمهٔ «ثبت دریافت وجه» روی موبایل بریده می‌شد:** روی موبایل
    فقط «دریافت» نمایش داده می‌شود (`hidden sm:inline` / `sm:hidden`).
    به‌طور کلی‌تر، `CardHeader` هم اصلاح شد (`min-w-0 flex-1` روی
    بخش عنوان/توضیح، `shrink-0` روی `action`) تا توضیح طولانی، دکمهٔ
    کنار خودش را از صفحه بیرون نراند.
  - **انتخاب چک از بین همهٔ چک‌ها (Combobox با فقط ۵۰ چک اول، فیلتر
    سمت کلاینت) با رشد تعداد چک‌ها غیرعملی است:** کامپوننت جدید
    `src/components/checks/check-picker.tsx` (`CheckPicker`) ساخته
    شد — دقیقاً هم‌الگو با `AdminPicker` — که با Debounce به
    `/api/v1/checks?search=...` (پارامتر `search` از قبل در API
    پشتیبانی می‌شد) وصل می‌شود و جستجوی واقعی سمت سرور انجام می‌دهد؛
    جایگزین Combobox قدیمی در فرم «ثبت دریافت وجه» (`checkMode ===
    "existing"`) شد. با باز شدن فیلد (قبل از تایپ چیزی)، ۵ چک آخرِ
    ثبت‌شده هم به‌طور پیش‌فرض نمایش داده می‌شوند تا انتخاب سریع بدون
    جستجو هم ممکن باشد.
  - **هم‌افتادگی «تاریخ دریافت» و «تاریخ سررسید» روی موبایل:** گرید
    دو ستونهٔ این دو `JalaliDatePicker` در `manual-payments-panel.tsx`
    به `grid-cols-1 sm:grid-cols-2` تغییر کرد — همان الگویی که در
    `check-form.tsx` از قبل درست بود؛ این یکی جا افتاده بود.

- **رفع شد — باگ ورود مبلغ در فرم چک (ارقام فارسی در Input کنترل‌شده):**
  فیلد مبلغ مقدار نمایشی رو با `toPersianDigits` به ارقام فارسی
  تبدیل می‌کرد، اما تابع `digitsOnly` قدیمی فقط ارقام ASCII رو نگه
  می‌داشت؛ در نتیجه با هر رقم جدید، ارقام فارسیِ از قبل تایپ‌شده به‌کلی
  پاک می‌شدند. راه‌حل: `digitsOnly`/`toEnglishDigits` مشترک در
  `src/lib/utils/format.ts` که قبل از فیلتر کردن، ارقام فارسی/عربی رو
  به ASCII نرمال‌سازی می‌کند. **قاعده کلی برای آینده:** هر `<input>`ی
  که مقدارش را با ارقام فارسی نمایش می‌دهد ولی state داخلی‌اش رشته
  خام دیجیت است، باید از این `digitsOnly` مشترک استفاده کند، نه یک
  Regex محلی `[^0-9]`.
- **نمایش «نام (شماره تلفن)» به‌جای فقط یکی از آن دو:** تابع مشترک
  `formatPersonWithPhone` در `format.ts` اضافه شد و در لیست/جزئیات
  چک، AdminPicker، و ستون مشتری لیست سفارش‌ها استفاده می‌شود.
- **ویرایش نام کاربر:** `PATCH /api/v1/users/:id` (Permission
  `USERS_UPDATE`، بدون محدودیت خودویرایشی چون تغییر نام ارتقاء
  دسترسی نیست) + دکمه ویرایش در `UserDetailCard`.

- **پاک‌کردن ناقص دیتابیس باعث می‌شود اولین کاربر جدید Super Admin
  نشود:** منطق «اولین کاربر = Super Admin» (`claimFirstAdminSlot` در
  `src/models/SystemFlag.ts`) یک Flag اتمیک در Collection جداگانه‌ی
  `systemflags` (سند با `key: "firstAdminAssigned"`) ذخیره می‌کند تا
  از Race Condition جلوگیری کند. اگر فقط Collection `users` پاک شود
  ولی `systemflags` باقی بماند، ورود بعدی با OTP یک کاربر جدید با نقش
  `customer` می‌سازد (نه Super Admin) — چون Flag از قبل «Claim شده»
  است. علامت این مشکل دقیقاً همین است: ورود موفق است، اما بلافاصله از
  `/dashboard` به `/` ریدایرکت می‌شود (طبق `dashboard/layout.tsx`:
  `if (user.role === "customer") redirect("/")`). **راه‌حل:** یا نقش
  کاربر موردنظر را مستقیماً در Collection `users` به `super_admin`
  تغییر بده، یا برای ریست کامل، هر دو Collection `users` و
  `systemflags` را با هم پاک کن تا منطق اولین کاربر دوباره کار کند.
- **(منسوخ — رفع شد) Address Book مستقل مشتری:** این ورودی می‌گفت
  دفترچه آدرس مستقل هنوز طراحی نشده؛ از آن زمان `/account/addresses`
  کامل ساخته شد و صفحه `/cart` هم مستقیم از همان آدرس پیش‌فرض
  استفاده می‌کند (نگاه کنید بخش ۳، Cart).
- **Wallet هنوز درگاه پرداخت/Top-up خودکار ندارد:** فقط تعدیل دستی
  توسط ادمین (طبق تصمیم صریح کارفرما — نسخه ساده). اگر در آینده
  مشتری بخواهد خودش کیف پول را شارژ کند، آن یک تصمیم/Task کاملاً جدا
  (اتصال درگاه پرداخت واقعی) است.
- **Cart↔Wallet اکنون وصل است (به‌روزرسانی):** با ساخت `POST
  /api/v1/checkout`، پرداخت ترکیبی Wallet+درگاه اکنون از روی Cart
  واقعی هم در دسترس است (فلگ `useWallet` در Checkout). ورودی قدیمی
  این بخش (که می‌گفت «هنوز وصل نیست») منسوخ شد.
- **بدون API واقعی Payout خودکار:** درخواست‌های برداشت یک صف بررسی
  دستی‌اند — ادمین باید واریز واقعی (کارت‌به‌کارت یا پایا/ساتنا) را
  خودش خارج از سیستم انجام دهد و فقط نتیجه را در Dashboard ثبت کند.
  اتصال به یک API واقعی Payout (اگر چنین سرویسی در آینده تهیه شود)
  یک تصمیم/Task جداست.
- **هزینه ارسال به فاصله وابسته نیست:** فقط قانون رایگان، پس‌کرایه و مبلغ
  ثابت پیش‌کرایه پیاده شده است (FIX-004، بخش ۲).
- **(منسوخ — در کد رفع شده؛ تأیید Phase 5: `reserve-stock.ts` شرط `stock: {$gte}` را داخل Query دارد، `$elemMatch` اتمیک) Race Condition واقعی Checkout هنوز به‌صورت کامل تحت بار همزمان
  تست نشده:** کسر موجودی در `createOrder()` با `Product.updateOne`
  ساده انجام می‌شود (بدون شرط `stock >= quantity` در خود Query)؛ در
  عمل به دلیل چک قبلی همان تابع (`variant.stock < item.quantity`)
  ریسک پایینی دارد اما از نظر ساختاری، برخلاف `adjustWalletBalance`،
  کاملاً Atomic نیست. این رفتار همانی است که از قبل (پیش از این
  جلسه) در `POST /api/v1/orders` وجود داشت؛ Checkout جدید فقط از
  همان تابع استفاده مجدد کرد، آن را تغییر نداد. اگر در آینده Traffic
  همزمان واقعی روی یک Variant کم‌موجودی مطرح شد، باید به الگوی
  `findOneAndUpdate` با شرط داخل Query (مثل `adjustWalletBalance`)
  مهاجرت کند.
- **بدون Integration/API Test واقعی:** تست‌های پروژه (از ابتدا) فقط
  Unit Test روی توابع خالص/Zod Schema هستند. اگر در آینده تست خودکار
  Route‌های واقعی با یک DB واقعی لازم شد، باید زیرساخت جداگانه‌ای
  (مثلاً `mongodb-memory-server`) به‌عنوان یک Task مجزا راه‌اندازی
  شود.
- **بدون اعتبارسنجی سمت سرور «شهر متعلق به استان است»:** چون
  `Order.shippingAddress` نام ذخیره می‌کند نه ID، این کنترل فقط در
  UI (Dropdown وابسته `ProvinceCitySelect`) تضمین می‌شود؛ یک Client
  دستکاری‌شده می‌تواند تئوریاً ترکیب نامعتبر بفرستد.

- **(منسوخ — در کد رفع شده؛ تأیید Phase 5: رزرو اتمیک با `CouponUserUsage`) مهم — محدودیت هر کاربر (`perUserLimit`) Coupon داخل یک
  Transaction نیست:** فقط یک‌بار قبل از رزرو ظرفیت بررسی می‌شود.
  **به‌روزرسانی:** از وقتی صفحه `/cart` ساخته شد، Coupon دیگر فقط از
  Dashboard در دسترس نیست — مشتریان واقعی هم‌زمان می‌توانند از
  چندین مرورگر Checkout بزنند، پس این ریسک دیگر تئوریک نیست. قبل از
  Traffic واقعی، باید با یک الگوی اتمیک‌تر (مثلاً Unique Index
  ترکیبی روی `{coupon, user}` وقتی `perUserLimit === 1`) بازبینی
  شود.
- اگر بعد از `claimFirstAdminSlot()` ساخت User شکست بخورد، پرچم
  قفل‌شده باقی می‌ماند و هیچ کاربری دیگر Super Admin نمی‌شود (نیاز به
  رفع دستی در دیتابیس). حالت بسیار نادر، برای سادگی فعلاً پذیرفته شده.
- **مهم — درگاه پرداخت فعلاً Sandbox است:** تا وقتی کاربر Merchant ID
  واقعی زرین‌پال را (بعد از احراز هویت کسب‌وکار در پنل zarinpal.com)
  در `ZARINPAL_MERCHANT_ID` قرار ندهد و `ZARINPAL_MODE=production`
  نشود، هیچ پرداخت واقعی/مالی از طریق لینک‌های ساخته‌شده انجام
  نمی‌شود — فقط تراکنش تست Sandbox.
- تست End-to-End واقعی (OTP/SMS/DB) هرگز از داخل Sandbox Claude قابل
  اجرا نیست (بدون دسترسی شبکه به MongoDB Atlas/sms.ir/Vercel API) —
  همیشه باید توسط کاربر روی Vercel Preview/Production تست شود.
- **مهم — عدم تطابق احتمالی MONGODB_URI بین محیط‌های Vercel:** اگه
  کاربری که قبلاً Super Admin شده بود، دوباره Login کرد و این‌بار نقشش
  `customer` بود (و در نتیجه Dashboard او را به `/` هدایت کرد)، علتش
  این نیست که کد اشتباه کار می‌کند — یعنی این حساب در یک دیتابیس
  *متفاوت* (یا خالی) ثبت‌نام شده، چون منطق «اولین کاربر = Super Admin»
  در سطح کل یک دیتابیس فقط یک‌بار اتفاق می‌افتد. باید `MONGODB_URI` در
  هر ۳ محیط Vercel (Production/Preview/Development) بررسی و یکسان‌سازی
  شود؛ رفع فوری: در MongoDB Atlas مستقیماً فیلد `role` کاربر مربوطه در
  Collection `users` را به `super_admin` تغییر بده.
- **علت شایع «هر بار باید Login کنم»:** معمولاً به مدت‌زمان Session
  ربطی ندارد (که الان ۹۰ روز است) بلکه به این دلیل است که هر
  Deployment جدید روی Vercel یک URL منحصربه‌فرد دارد و Cookie بین
  Domainهای متفاوت به اشتراک گذاشته نمی‌شود؛ باید همیشه از آدرس ثابت
  Production (نه لینک هر Deployment) استفاده شود.

**کارت‌های محصول صفحه اصلی (شگفت‌انگیزها/پرفروش‌ترین‌ها/جدیدترین‌ها)
به Backend واقعی وصل شدند — دیگر Mock ندارند.** طبق درخواست صریح
کارفرما («کارت محصولات رو به بک اند واقعی وصل کن و موک‌ها رو حذف
کن»)، هم‌الگو با Banner/Category/Brand:

- ماژول جدید `src/lib/storefront/homepage-products.ts` — سه تابع
  `getAmazingOfferProductCards`، `getBestSellerProductCards`،
  `getLatestProductCards`؛ هر سه مستقیماً از DB می‌خوانند (بدون
  Round-trip HTTP به API خودِ پروژه)، دقیقاً هم‌الگو با
  `getActiveBanners`/`getHomepageCategories` در `page.tsx`.
- **شگفت‌انگیزها:** از `AmazingOffer`های واقعاً فعال (`isActive` +
  در بازهٔ `startAt`/`endAt`) با `populate` محصول (`match: { status:
  "published" }`) — دقیقاً هم‌الگو با Serialize موجود در
  `GET /api/v1/amazing-offers`؛ `finalPrice` از همان
  `computeAmazingOfferPrice` محاسبه می‌شود.
- **پرفروش‌ترین‌ها:** با `Order.aggregate` واقعی — جمع `quantity`
  آیتم‌ها به‌ازای هر `items.product`، با کنار گذاشتن سفارش‌های
  `cancelled`/`returned`؛ معیار مستند و در آینده قابل تغییر
  (مثلاً محدود به ۳۰ روز اخیر) بدون تغییر امضای تابع.
- **جدیدترین‌ها:** `Product.find({status:"published"})` مرتب‌شده
  بر اساس `createdAt` نزولی.
- هر سه از یک `pickRepresentativeVariant` مشترک استفاده می‌کنند
  (ارزان‌ترین Variant فعال/موجود بعد از تخفیف خودش، با Fallback
  منطقی) — Export شده و تست Unit کامل دارد
  (`homepage-products.test.ts`، ۶ تست).
- «رنگ‌های دیگر» روی کارت از Variantهای فعال محصول (`colorId`
  یکتا) با یک Query دسته‌جمعی `Color.find({_id:{$in:...}})`
  ساخته می‌شود (نه یک Query جدا به‌ازای هر محصول).
- محصولات بدون تصویر یا بدون هیچ Variant قابل‌نمایش از هر سه ردیف
  فیلتر می‌شوند تا کارتی با تصویر خالی رندر نشود.
- سه Component (`AmazingOffersSection`/`BestSellersSection`/
  `LatestProductsSection`) دیگر Mock داخلی ندارند؛ حالا `items:
  ProductCardData[]` را به‌عنوان Prop می‌گیرند (هم‌الگو با
  `HeroSlider`/`CategoryShortcuts`)، `page.tsx` این سه را با
  Getterهای `try/catch`-دار (`getAmazingOffersSafe` و مشابه) پر
  می‌کند تا خرابی موقت DB مثل بقیهٔ بخش‌های صفحه اصلی فقط همان ردیف
  را خالی کند، نه کل صفحه را.
- Product در حال حاضر فیلد `imageBlurDataUrl` ندارد (برخلاف
  Banner/Category)، پس Mesh Blur روی این کارت‌ها فعلاً `null`
  است — اگر در آینده به Product اضافه شد، فقط همین سه Getter باید
  به‌روزرسانی شوند.

تست‌ها: TS/ESLint/Vitest (۳۳۵ تست، ۶ تست جدید
`pickRepresentativeVariant`)/Build همه سبز.

**ردیف‌های محصول اختصاصی برای دسته‌بندی‌های اولویت صفر اضافه شد.**
طبق درخواست صریح کارفرما («هر دسته‌بندی‌ای که اولویت صفر بهش داده
شده باشه رو ... مثل بخش پرفروش‌ها و جدیدترین‌ها ... کروسل داشته
باشه»):

- تابع جدید `getPriorityCategorySections` در
  `src/lib/storefront/homepage-products.ts` — دسته‌بندی‌های سطح
  اول را می‌گیرد که هم `showOnHomepage` دارند و هم «اولویت نمایش»
  (فیلد `sortOrder`، همان که در فرم Dashboard برچسب «اولویت نمایش
  در صفحه اصلی» دارد) دقیقاً `0` است.
- **فرض صریح (مستندشده اینجا چون در درخواست دقیق مشخص نشده بود):**
  «اولویت صفر» یعنی همان `sortOrder === 0` — همان فیلدی که برای
  ترتیب ردیف دسته‌بندی‌های صفحه اصلی (`CategoryShortcuts`) هم
  استفاده می‌شود؛ مقدار پیش‌فرض این فیلد هم `0` است، پس این ویژگی
  فقط برای دسته‌بندی‌هایی فعال می‌شود که علاوه‌بر `showOnHomepage`،
  این فیلد را دست‌نخورده/صفر رها کرده باشند یا عمداً `0` گذاشته
  باشند.
- محصولات هر دسته = محصولات متصل به خودِ آن دستهٔ سطح اول **یا** به
  یکی از زیردسته‌های مستقیمش (`buildCategoryIdGroups`، تابع خالص با
  تست Unit مستقل) — چون در فرم محصول، دسته‌بندی می‌تواند یک زیردسته
  هم باشد (گزینه‌های با پیشوند «⤷»).
- هر دسته، جدیدترین محصولات منتشرشدهٔ خودش را نشان می‌دهد (همان
  منطق مرتب‌سازی «جدیدترین‌ها»)؛ دسته‌ای که فعلاً هیچ محصول
  قابل‌نمایشی ندارد از خروجی حذف می‌شود (هیچ ردیف خالی رندر
  نمی‌شود).
- Component جدید `CategoryProductsSection` — دقیقاً هم‌شکل
  `BestSellersSection`/`LatestProductsSection` (همان `ProductCard`،
  هدر مشکی بدون رنگ برند اختصاصی، آیکون عمومی `LayoutGrid`).
  `page.tsx` تعداد نامشخصی از این Component را با `.map` روی خروجی
  `getPriorityCategorySectionsSafe` (Wrapper با `try/catch`، هم‌الگو
  با بقیهٔ ردیف‌ها) رندر می‌کند، بعد از «جدیدترین‌ها» و پیش از
  `FeaturesRow`.
- `seeAllHref` هر بخش موقتاً به `/products/category/[slug]` اشاره
  می‌کند؛ آن صفحه هنوز طراحی نشده است.

تست‌ها: TS/ESLint/Vitest (۳۳۸ تست، ۳ تست جدید
`buildCategoryIdGroups`)/Build همه سبز.

**فیلد «اولویت نمایش» به محصول اضافه شد و در تمام ردیف‌های
Storefront اعمال می‌شود.** طبق درخواست صریح کارفرما («مثل همین
اولویت دسته‌بندی‌ها ... عدد کمتر یعنی اولویت بیشتر»):

- `Product.sortOrder` (عدد، پیش‌فرض `0`) — دقیقاً هم‌نام و هم‌معنا
  با `sortOrder` در Category/Banner/Brand؛ در فرم محصول (بخش
  «افزودن/ویرایش محصول») به‌عنوان «اولویت نمایش در فروشگاه» قابل
  تنظیم است، با همان متن راهنمای Category («عدد کوچک‌تر زودتر
  نمایش داده می‌شود»).
- در `src/lib/storefront/homepage-products.ts`، تابع خالص جدید
  `sortByPriority` (مرتب‌سازی *پایدار* صعودی، `?? 0` برای محصولات
  بدون این فیلد؛ ۴ تست Unit) به‌عنوان یک لایهٔ مرتب‌سازی *اول* روی
  معیار طبیعی هر ردیف اعمال می‌شود — یعنی اولویت جایگزین معیار
  قبلی نمی‌شود، فقط جلوتر می‌ایستد؛ در تساوی اولویت، همان ترتیب
  قبلی (جدیدترین/پرفروش‌ترین/نزدیک‌ترین به پایان Offer) حفظ
  می‌شود:
  - جدیدترین‌ها → اولویت، سپس تاریخ ایجاد
  - پرفروش‌ترین‌ها → اولویت، سپس مجموع فروش واقعی
  - شگفت‌انگیزها → اولویت، سپس نزدیک‌ترین به پایان Offer
  - ردیف‌های دسته‌بندی اولویت-صفر → اولویت، سپس تاریخ ایجاد
- **نکتهٔ فنی مهم (چرا مستقیم در Query خودِ Mongo مرتب‌سازی
  نشد):** Mongo مقدار *نبودِ* یک فیلد در Sort را «کوچک‌تر از هر
  عدد» حساب می‌کند، نه معادل `0` — یعنی اگر مستقیم
  `.sort({sortOrder:1,...})` می‌زدیم، محصولات قدیمی‌ای که این
  فیلد را اصلاً ندارند (قبل از این تغییر ساخته شده‌اند) همیشه
  جلوتر از محصولاتی می‌افتادند که عمداً `sortOrder: 0` گرفته‌اند —
  دقیقاً همان دستهٔ باگ «Mongoose schema defaults don't backfill»ی
  که قبلاً چند بار در این پروژه رفع شده. راه‌حل: هر تابع یک
  Candidate Pool بزرگ‌تر (۴ برابر، `PRIORITY_OVER_FETCH_MULTIPLIER`)
  با همان معیار طبیعی قبلی می‌گیرد، بعد در جاوااسکریپت با `?? 0`
  مرتب می‌شود، سپس به تعداد نهایی برش می‌خورد.
- مدل/Validation/فرم/صفحهٔ ویرایش همه به‌روزرسانی شدند
  (`Product.sortOrder`، `createProductSchema`، `ProductForm`،
  `EditProductPage` با `product.sortOrder ?? 0`).

تست‌ها: TS/ESLint/Vitest (۳۴۲ تست، ۴ تست جدید
`sortByPriority`)/Build همه سبز.

**فیلد «اولویت» به هر Variant محصول اضافه شد — قیمت کارت/صفحه محصول
اکنون بر اساس این اولویت انتخاب می‌شود.** طبق درخواست صریح کارفرما
(«اون ورینتی که عدد کمتری داره اولویت بیشتری داشته باشه»، هم‌معنا با
اولویت Product/Category موجود:

- `IProductVariant.sortOrder` (عدد، پیش‌فرض `0`) — دقیقاً هم‌الگو با
  `Product.sortOrder`؛ Variantهای قدیمی‌تر بدون این فیلد باید همیشه
  با `?? 0` خوانده شوند (همان قاعدهٔ همیشگی «Mongoose defaults don't
  backfill»).
- `pickRepresentativeVariant` (منبع واحد انتخاب Variant نماینده —
  هم روی کارت‌های صفحه اصلی، هم روی قیمت صفحه جزئیات محصول استفاده
  می‌شود) حالا **اول** بر اساس این اولویت مقایسه می‌کند (عدد
  کوچک‌تر برنده است)؛ فقط در تساوی اولویت به معیار قبلی (ارزان‌ترین
  Variant بعد از تخفیف) برمی‌گردد — یعنی رفتار قبلی برای محصولاتی
  که همهٔ Variantهایشان اولویت پیش‌فرض `0` دارند (تقریباً همهٔ
  محصولات فعلی) بدون تغییر می‌ماند.
- UI: فیلد «اولویت Variant» به `VariantEditor` اضافه شد (همان متن
  راهنمای اولویت دسته‌بندی: «عدد کوچک‌تر یعنی اولویت بیشتر»).
- **محدودیت فعلی مستندشده:** صفحهٔ جزئیات محصول هنوز هیچ سوییچر
  دیداری بین Variantها ندارد (طبق Scope فعلی Phase — فقط
  عنوان/قیمت). این تغییر تعیین می‌کند «کدام Variant پیش‌فرض انتخاب و
  قیمتش نشان داده شود»، اما نمایش/انتخاب دستی سایر Variantها توسط
  خود کاربر همچنان یک ماژول جداگانه و آینده است.

تست‌ها: TS/ESLint/Vitest (۳۷۶ تست، ۴ تست جدید
`pickRepresentativeVariant`)/Build همه سبز.

**سیستم «دعوت دوستان» (Referral)** — قانون پاداش: FIX-012 در بخش ۲.

- کد رفرال هر کاربر بعد از اولین خرید خودش ساخته می‌شود
  (`processReferralEventsAfterOrder` از `createOrder()`، Best-effort)؛
  نبودِ `User.referralCode` یعنی «هنوز فعال نشده».
- `Referral`: یک رکورد به‌ازای هر دعوت‌شده (`invitee` یکتا). تاریخ ساخت
  آن شروع مدت پاداش است.
- `ReferralPayout`: پاداش واریزشده هر دعوت‌کننده در هر دوره
  (`{period, referrer}` یکتا)، Snapshot با ریز سفارش‌ها.
- `ReferralSettings` (Singleton): `enabled` (پیش‌فرض `false`)،
  `maxReferralsPerUser`، `rewardPercentage`، `rewardMonths`.
- ثبت‌نام: `?ref=`، لینک کوتاه `/r/CODE` یا کد دستی در مرحله «خوش آمدید»؛ فقط
  برای کاربر تازه‌ساخته‌شده (`attachReferrerOnSignup`؛ جزئیات: FIX-017، بخش ۲).
- Storefront: `/account/referral`. Dashboard: `/dashboard/settings/referral`
  و `/dashboard/referral-rewards`.

**بنر «دعوت دوستان» در `/account` بازطراحی شد** — طبق اسکرین‌شات
رفرنس دقیق دومِ کارفرما (صفحه «حساب من» یک اپ دیگر): به‌جای یک
ردیف ساده داخل لیست «خرید و سفارش‌ها»، حالا یک بنر گرادیانی
تمام‌عرض درست زیر کارت پروفایل است (`ReferralAccountBanner`) —
چیدمان دقیقاً مثل رفرنس (آیکون هدیه سمت راست در جعبه نیمه‌شفاف،
عنوان/توضیح وسط، فلش سمت چپ)، فقط با گرادیان `--sf-accent` →
`--sf-ink-soft` خودمان به‌جای بنفش رفرنس. هنوز فقط وقتی
`ReferralSettings.enabled` باشد نمایش داده می‌شود.

**بررسی گزارش خطای ۴۰۴ روی لینک `/account/referral`:** مسیر در
Build واقعاً ساخته می‌شود (`ƒ /account/referral` در خروجی
`next build`) و `src/proxy.ts` (تنها Middleware پروژه) فقط روی
`/dashboard/:path*` اثر دارد — پس هیچ Route Guard ای این مسیر را
مسدود نمی‌کند. علت محتمل: تأخیر/شکست Deploy خودکار Vercel برای
Commitِ قبلی، یا تست قبل از فعال‌کردن `enabled` در تنظیمات (که
باعث پیام «در دسترس نیست» می‌شود، نه ۴۰۴ واقعی). نیاز به تأیید
کارفرما بعد از این Push که آیا مشکل برطرف شده.

## 15. TODO (نزدیک)

- [ ] **Reviews:** تست دستی روی Vercel: ثبت نظر، آپلود تصویر ۳:۴ (خریدار
  `delivered`)، Approve/Reject/Delete در `/dashboard/reviews`، و بررسی
  Unique Index واقعی. سپس Phase Storefront (نمایش نظرات، فرم، Cropper ۳:۴،
  Pagination) با `listApprovedReviews`/`getProductReviewStats`.

- [ ] **Notification System:** در Vercel `CRON_SECRET` (حداقل ۱۶ نویسه) را
  تنظیم کن، Deploy کن و اجرای واقعی Cron + Bell/`/notifications` +
  ادیتور Dashboard را دستی تست کن. تست DB/API واقعی (نیاز به
  `mongodb-memory-server` → N.5) و اسکریپت `verify`/`madge` (خارج از Scope) هنوز
  انجام نشده. زمان یادآوری انقضا فعلاً فقط ۲۴ ساعت (تک‌مقدار env).
- [ ] تست واقعی Orders روی Vercel (ساخت سفارش دستی، جستجوی محصول
  زنده، تغییر وضعیت با State Machine، بررسی کسر/بازگردانی موجودی،
  دریافت واقعی پیامک اطلاع‌رسانی تغییر وضعیت)
- [ ] تست واقعی Discounts + Amazing Offers روی Vercel (ساخت Offer،
  بررسی Countdown، انقضای خودکار بعد از `endAt`، جلوگیری از Offer
  همپوشان، نمای `/dashboard/discounts`)
- [ ] تست واقعی Customers روی Vercel (جستجو، Pagination، تعداد سفارش
  و مجموع خرید صحیح، صفحه جزئیات با تاریخچه سفارش‌ها)
- [ ] تست واقعی Payment روی Vercel با Sandbox زرین‌پال (ساخت لینک از
  صفحه سفارش، پرداخت تستی، بازگشت به `/payment/result`، ثبت صحیح
  `refId`/`cardPan`، رفتار Callback روی لغو کاربر)
- [ ] وقتی کاربر Merchant ID واقعی زرین‌پال را فرستاد: `ZARINPAL_MERCHANT_ID`
  و `ZARINPAL_MODE=production` را در Vercel تنظیم و یک تراکنش واقعی
  کم‌مبلغ تست کن
- [ ] تست واقعی Coupon روی Vercel (ساخت Coupon عمومی/خصوصی، اعمال در
  فرم سفارش، رد کد منقضی/غیرفعال/سقف مصرف/Private غیرمجاز، بررسی
  اینکه با فعال بودن Payment Reward هم‌زمان، Coupon همیشه برنده
  می‌شود، صفحه `/dashboard/settings/discounts`)
- [ ] محدودیت هر کاربر (`perUserLimit`) Coupon را به یک الگوی
  اتمیک‌تر ارتقا بده — دیگر فرضی نیست، چون Coupon از طریق صفحه
  `/cart` واقعاً در دسترس مشتریان است (بند Known Issues بالا)
- [ ] بج تعداد سبد خرید در `MobileBottomBar` سراسری را به تعداد
  واقعی `Cart` وصل کن (فعلاً همیشه `۰` — نگاه کنید بخش ۳، Cart)
- [x] صفحه «سفارش‌های من» (`/orders`) برای Storefront — ساخته شد
  (بخش ۳، بعد از بخش In Progress قبلی)
- [x] صفحه جزئیات تک‌سفارش (`/orders/[id]`) — ساخته شد (بخش ۳،
  همان بخش «سفارش‌های من»)
- [ ] تست واقعی تقویم شمسی و Code Generator روی Vercel (ساخت Coupon
  با تاریخ شروع/انقضای شمسی، بررسی صحت تبدیل به تاریخ میلادی ذخیره‌شده،
  پیشنهاد خودکار کد در بدو باز شدن فرم، دکمه پیشنهاد مجدد)
- [ ] تست واقعی `JalaliDateTimePicker` روی Amazing Offer روی Vercel
  (ساخت Offer با ساعت/دقیقه شمسی، بررسی صحت لحظه Countdown نسبت به
  زمان واقعی سرور)
- [ ] تست واقعی Activity Log روی Vercel (تغییر نقش/وضعیت کاربر، تغییر
  وضعیت سفارش، عملیات Coupon/Amazing Offer/Discount Settings — هرکدام
  باید بلافاصله در `/dashboard/settings/activity-log` ظاهر شوند)
- [x] تصمیم درباره شروع Storefront — تأیید شد، در حال ساخت
- [ ] تست واقعی PWA روی Vercel (HTTPS): نصب از Chrome موبایل/دسکتاپ،
  آیکون صحیح، عدم نمایش بنر تا ۳۰ روز بعد از «بستن»
- [ ] مرحله ۲ Storefront: HeroSlider — نیاز به مدل `Banner` جدید
  (تصویر، لینک، ترتیب، فعال/غیرفعال) که هنوز وجود ندارد؛ باید قبل از
  این مرحله ساخته شود
- [ ] یک بخش تنظیمات جدید در Dashboard برای مدیریت لینک‌های شبکه‌های
  اجتماعی (واتساپ بیزینس/تلگرام/اینستاگرام/روبیکا/ایتا) — کاربر گفته
  این‌ها باید از پنل مدیریت شوند، نه Environment Variable؛ فعلاً در
  Footer (مرحله ۷ Storefront) Placeholder گذاشته خواهد شد تا این
  بخش Settings ساخته شود
- [x] مدل `Cart` (کاربر لاگین‌شده) — ساخته شد (بخش ۹)
- [x] مدل `Favorite` (Watchlist محصول تکی) — ساخته شد (Product
  Details → Top Bar، بخش ۲)
- [x] صفحه کامل `/favorites` (لیست علاقه‌مندی‌های کاربر) — ساخته شد
  (بخش ۳، بعد از بخش Favorite)
- [x] نمودار واقعی قیمت — ساخته شد (FIX-022، بخش ۲)

## 16. Do Not Change (بدون دلیل قوی)

- فرمت پاسخ API (`apiSuccess`/`apiError`)
- Design Tokens پایه (رنگ Primary، Radius)
- ایمیل Commit Author باید همیشه `persboy.dev@gmail.com` باشد (باید با
  ایمیل حساب GitHub مطابقت داشته باشد، وگرنه Vercel Deployment را با
  خطای "Fix Git Configuration" مسدود می‌کند)
- استفاده از `src/proxy.ts` (نه `middleware.ts`)
- محدودیت عمق ۲ سطح Category — اگر تغییر کند، هم UI هم
  `category-depth.ts` هم Products (چون به Category وابسته است) باید
  هماهنگ به‌روز شوند
- منبع محاسبه قیمت نهایی فقط `computeFinalPrice()` در
  `src/lib/utils/pricing.ts` — هرگز این فرمول را در جای دیگری (مثلاً
  مستقیم در JSX) تکرار نکن، چون بعداً ناهماهنگ می‌شود

## 17. Environment Variables

نام کامل در `.env.example`. خلاصه:
`MONGODB_URI`, `AUTH_SECRET`, `OTP_HASH_SECRET`, `CLOUDINARY_CLOUD_NAME`,
`CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `SMS_IR_API_KEY`,
`SMS_IR_LINE_NUMBER`, `SMS_IR_OTP_TEMPLATE_ID` (=963650)،
`ZARINPAL_MERCHANT_ID`, `ZARINPAL_MODE` (=sandbox پیش‌فرض)،
`NEXT_PUBLIC_APP_URL` (اختیاری — خودکار از VERCEL_URL)، `NODE_ENV`.
اعلان‌ها (همه اختیاری): `CRON_SECRET`, `NOTIFICATION_TIMEZONE`,
`SPECIAL_OFFER_NOTIFICATION_HOUR`, `SPECIAL_OFFER_NOTIFICATION_MINUTE`,
`COUPON_EXPIRY_REMINDER_HOURS`.

`SMS_IR_LINE_NUMBER` فعلاً فقط برای استفاده احتمالی آینده از متد Bulk
نگه داشته شده؛ OTP از آن استفاده نمی‌کند. هیچ مقدار واقعی Secret هرگز
نباید Commit شود (`.gitignore` با الگوی `.env*` + استثنای فایل‌های
`*.example`).

**مهم — سوییچ زرین‌پال به Production:** هیچ کد یا Deploy جدیدی لازم
نیست. فقط در Vercel → Settings → Environment Variables مقدار
`ZARINPAL_MERCHANT_ID` را به Merchant ID واقعی (بعد از احراز هویت
کسب‌وکار در پنل zarinpal.com) و `ZARINPAL_MODE` را به `production`
تغییر بده و یک Redeploy بزن.

## 18. Deployment Notes

- Vercel مستقیماً به `mohamadpersboy/cms` (branch `main`) وصل است.
  کاربر Environment Variableها را مستقیماً در Vercel Dashboard تعریف
  کرده (کامل تا این مرحله).
- `scripts/vercel-env-sync.sh`: ابزار کمکی برای Bulk-sync کردن
  Environment Variables با Vercel CLI (در صورت نیاز آینده به تغییر
  دسته‌جمعی مقادیر). کاربر فعلاً از این استفاده نکرد و دستی وارد کرد.
  Claude نمی‌تواند این را خودش اجرا کند (Sandbox Claude به
  `api.vercel.com` دسترسی شبکه ندارد).
- `next.config.ts` هنوز پیش‌فرض است — تنظیمات Image Domains برای
  Cloudinary باید موقع Feature Products اضافه شود.

---

## مهاجرت Docker/VPS — تصمیم‌ها و وضعیت (Nov 2026، Branch `docker-migration`)

- **VPS:** iranicaserver.com، Ubuntu 22.04، ۶ vCPU، ۹.۷ GiB RAM، ۴ GiB Swap، یک دیسک ۸۹ GB، IP ثابت. روی همان سرور کاربر `shanilo` و یک `mongod` بومی (127.0.0.1:27017) برای پروژه‌ای دیگر هست. **دست نزن.** Mongo فروشگاه داخل Docker و شبکه داخلی است.
- **داده:** Atlas و Cloudinary فقط داده ساختگی دارند. **انتقال داده لازم نیست.** DB روی VPS از صفر شروع می‌شود (ادمین اولیه در فاز ۶).
- **دامنه:** `saghatchi.ir` (nic.ir، DNS همان‌جا). تصاویر: `media.saghatchi.ir` (دیسک VPS).
- **FTP ParsPack:** طبق تأیید مالک، این سرویس فقط FTP ساده را پشتیبانی می‌کند؛ انتقال رمز و فایل رمزنگاری نمی‌شود. اطلاعات سرور در یادداشت محلی/Secret می‌ماند (در Git ثبت نشود)، پورت ۲۱ و ProFTPD. یادداشت قبلی دربارهٔ پذیرش `AUTH SSL` مبنا نیست و FTPS پشتیبانی‌شده فرض نمی‌شود. ریسک: شنود یا دستکاری ارتباط بین VPS و ParsPack. از کاربر اختصاصی با دسترسی محدود، رمز قوی در Secret و محدودیت IP در صورت پشتیبانی استفاده شود. حساب FTP اختصاصی طبق تأیید مالک آماده است؛ ورود/آپلود واقعی از VPS هنوز تأیید نشده است.
- **Backup:** رمزنگاری‌شده (داده کاربران خصوصی است). تصاویر عمومی‌اند.
- **انتقال Image (Pull، نه Push):** Runnerهای GitHub به پورت 22 VPS نمی‌رسند (Timeout؛ ترافیک ورودی از خارج احتمالاً فیلتر است، NOT VERIFIED). پس VPS خودش Image را از GHCR می‌کشد. `.github/workflows/ci.yml` (پس از عبور همه Gateها) برای هر Push روی `docker-migration` ایمیج `ghcr.io/mohamadpersboy/storefront:<SHA کامل>` را منتشر می‌کند. روی VPS: `sudo bash /opt/storefront/repo/scripts/vps/update.sh` (Pull مخزن، Pull ایمیج HEAD، Deploy با Health Check و Rollback خودکار). `latest` نداریم. GHCR از VPS در دسترس است (Tag لیست شد).
- **Docker از ایران:** Docker Hub و `download.docker.com` مسدودند (403). Mirror `docker.arvancloud.ir` کار می‌کند (Digest پین شود). Docker از `apt` به‌روز نمی‌شود: **ریسک؛ به‌روزرسانی امنیتی دستی.**
- **ساعت سرور:** UTC می‌ماند (Cronهای پروژه UTC‌اند). انحراف عمدی از مسترپرامپت.
- **سپهر (NOT VERIFIED):** `mabna.shaparak.ir` از VPS روی DNSهای تست‌شده NXDOMAIN داد. در فاز ۱۱ حل شود. DNS سرور 1.1.1.1/8.8.8.8 است؛ Containerها هم همین را می‌گیرند.
- **TODO فاز ۲:** Deploy Key فقط‌خواندنی برای Clone مخزن روی VPS؛ Secretهای `VPS_HOST`، `VPS_SSH_KEY`، `VPS_KNOWN_HOSTS` در Environment `vps-production`؛ Variables `NEXT_PUBLIC_*`؛ تمرین Deploy و Rollback؛ Revoke کردن Token شخصی.

### وضعیت فاز ۲ و ۳ (به‌روز: 2026-11-29) — State Snapshot
وضعیت هر مورد دقیقاً یکی از: VERIFIED، NOT VERIFIED، TODO، ACCEPTED RISK.

| مورد | وضعیت | شاهد / توضیح |
|---|---|---|
| Deploy واقعی از GHCR روی VPS (`healthy`, `/api/health`) | VERIFIED | Image `8702f93`؛ خروجی ترمینال |
| Rollback خودکار (Image خراب → برگشت) | VERIFIED | تمرین روی VPS، exit 1 و `healthy` |
| Image جدید بدون npm/corepack/yarn روی VPS | NOT VERIFIED | در CI اجرا می‌شود؛ روی VPS هنوز نه (`update.sh`) |
| `npm audit --omit=dev` | VERIFIED | ۰ آسیب‌پذیری |
| Trivy روی Image نهایی (HIGH/CRITICAL، Secret) | VERIFIED | در `ci.yml` پیش از Push؛ ۰ یافته |
| Digest پایه Node (64 hex کامل) | VERIFIED | `Dockerfile` خط ۸ |
| Import استان/شهر فقط `.xlsx` | VERIFIED | کد، UI، README، API.md و تست‌ها |
| آسیب‌پذیری ابزار توسعه (vite، vitest، js-yaml، typescript-eslint، minimatch، brace-expansion 5) | ACCEPTED RISK | جزئیات: `docs/SECURITY-DEBT.md`؛ در Runtime نیستند |
| `npm update` با خطای `edgesOut` | TODO | روی ایستگاه دیگر/npm جدیدتر امتحان شود |
| Major ها (eslint 10، typescript 7، vitest 5، @types/node 26) | TODO | عمداً دست‌نخورده |
| Token شخصی قدیمی GitHub Revoke شود | TODO (کار کاربر) | تا انجام نشود ریسک باز است |
| Docker روی VPS از apt به‌روز نمی‌شود (download.docker.com مسدود) | ACCEPTED RISK | به‌روزرسانی امنیتی دستی |
| FTP ParsPack با FTP ساده | پروتکل تأییدشده؛ ورود/آپلود NOT VERIFIED | رمز و فایل بدون رمزنگاری منتقل می‌شوند؛ ریسک MITM ثبت شده است |
| `mabna.shaparak.ir` از VPS | NOT VERIFIED | NXDOMAIN روی DNSهای تست‌شده (فاز ۱۱) |
| نام سرور FTP در تاریخچه Git عمومی | ACCEPTED RISK | از فایل حذف شد؛ در تاریخچه می‌ماند؛ رمز بعد از فاز ۷ عوض شود |


### نتایج فاز ۴ — تست واقعی (CI، Commit `ce70f98`، 2026-11-30)

| مورد | وضعیت | شاهد / توضیح |
|---|---|---|
| Vitest واحد روی Node 24 | VERIFIED | ۹۸۹ موفق، ۰ شکست، ۳ Skip |
| Integration روی Mongo واقعی 8.0.4 (Replica Set تک‌نود، Primary تأییدشده) | VERIFIED | ۶ فایل، ۳۶ تست، ۳۶ موفق |
| ۳ تست Skip‌شده = `get-or-create-cart.integration.test.ts` | VERIFIED | علت: بدون `CART_INTEGRATION_MONGODB_URI` عمداً Skip می‌شوند (شرط هنوز معتبر). در CI با DB واقعی اجرا شدند: ۳/۳ موفق |
| Transaction واقعی (Commit، Isolation، Rollback، خطای دوم و Rollback اول) | VERIFIED | `transaction.itest.ts` (۴ تست): Session غیر null، تغییر قبل از Commit بیرون از Session دیده نمی‌شود، شمارنده‌های `serverStatus.transactions` زیاد می‌شوند |
| ISR و `ISR_STRICT` روی Image واقعی + Mongo واقعی (DB وصل، قطع، وصل) | VERIFIED | `/about`: در قطع DB برنامه Strict در ۲۰ از ۲۰ نمونه محتوای قبلی را نگه داشت؛ برنامه شاهد (`ISR_STRICT=0`) محتوا را از دست داد؛ بعد از وصل DB و تغییر محتوا هر دو محتوای جدید را نشان دادند |
| Docker Runtime: UID 1001، بدون npm/npx/corepack/yarn، Health، Restart، حجم، بدون Secret در لایه‌ها | VERIFIED | `scripts/ci/runtime-smoke.sh`؛ حجم Image ۱۰۵ MB؛ Trivy با `scanners: vuln,secret` هم ۰ یافته |
| Playwright Smoke: ثبت‌نام/ورود با OTP، سبد، پرداخت، سفارش‌ها، حساب | VERIFIED با Mock | **Mock فقط:** SMS.ir و درخواست/تأیید Zarinpal Sandbox (`e2e/support/mock-externals.cjs`، فقط تست). **واقعی:** Next (Image تولید)، Mongo، Auth، سبد، سفارش، ثبت پرداخت، Route بازگشت از درگاه. Checkout از داخل مرورگر با API خود برنامه زده می‌شود، نه با فرم UI. این **تست E2E با درگاه/پیامک واقعی نیست** |
| تست بار سبک (autocannon، ۱۰ اتصال، ۱۵ ثانیه، فقط GET) | VERIFIED | صفحه اصلی ۲۳۷۸ req/s، p99 = 8 ms؛ API سبد (احراز شده) ۶۱۴ req/s، p99 = 27 ms؛ ۰ خطا. روی Runner مشترک GitHub؛ ظرفیت VPS را نشان نمی‌دهد |
| Quality Gate قبل از انتشار Image | VERIFIED | اجرای شکست‌خورده (ISR یا E2E) هیچ Image منتشر نکرد؛ اجرای سبز `ce70f98` Image را منتشر کرد |
| Zarinpal/Sepehr/SMS.ir واقعی | NOT VERIFIED | فاز ۱۱ |
| ISR و Transaction روی Mongo داخل VPS (Auth، Keyfile، rs0 فاز ۶) | NOT VERIFIED | فاز ۶ |
| Image فاز ۳/۴ (بدون npm) روی VPS | NOT VERIFIED | کاربر باید `update.sh` را اجرا کند |
| Playwright روی مرورگرهای غیر Chromium و دسکتاپ | TODO | فقط Chromium موبایل (390×844) |

- **Quality Gate (`.github/workflows/ci.yml`):** Image فقط وقتی منتشر می‌شود که ESLint، Typecheck، Vitest، Next Build، Secret Scan (gitleaks)، تست Integration روی Mongo واقعی، Docker Build، Trivy و Smoke Runtime همه موفق باشند. Image منتشرشده همان Image اسکن‌شده است؛ Tag = SHA کامل؛ `latest` ممنوع. Workflow `docker-image.yml` فقط برای `main` و PR است (اجرای تکراری برای `docker-migration` حذف شد).

---

## فاز ۵ — ممیزی و رفع باگ (Dec 2026، Branch `docker-migration`)

> وضعیت: کد و تست آماده؛ Commit/Push پس از تأیید گزارش. هیچ تغییری روی `main`، VPS یا دیتابیس زنده نبود.
> محیط تست: Node 22 در Sandbox (پروژه Node 24)؛ تست Integration با Mongo واقعی در CI اجرا می‌شود (NOT VERIFIED تا آن زمان).

### اصلاح‌شده (هر مورد: اول تست بازتولید، بعد اصلاح)
| # | مورد | محل | شدت | تست |
|---|------|-----|-----|-----|
| F1 | ثبت برداشت: شکست ساخت درخواست بعد از کسر، پول را گم می‌کرد | `src/lib/wallet/create-withdrawal.ts`، `wallet/withdrawals/route.ts` | High | `create-withdrawal-route.test.ts` (۵) |
| F2 | تعدیل دستی کیف پول Idempotent نبود | `wallets/[userId]/adjust/route.ts`، `wallet-keys.ts`، `wallet-manager.tsx` | High | `adjust-route.test.ts` (۸) |
| F3 | درخواست ساخت پرداخت زرین‌پال Timeout نداشت | `src/lib/payment/zarinpal.ts` | Medium | `zarinpal-request-timeout.test.ts` (۳) |
| S1 | شمارنده تلاش OTP غیراتمیک (دور زدن سقف با درخواست موازی) | `src/lib/auth/otp-flow.ts` | High | `otp-consume-race.test.ts` (۵) |
| S2 | نبود هدرهای امنیتی پایه | `next.config.ts` | Medium | `security-headers.test.ts` (۳) |
| S3 | «اولین کاربر = Super Admin» فقط به Flag تکیه داشت (خطر Cutover) | `otp/verify/route.ts` | High | `first-admin-role.test.ts` (۴) |

نکات فنی:
- F1: کسر و ساخت درخواست در یک Transaction. در Standalone جبران با `withdrawal-refund:<id>` فقط اگر کسر اعمال شده باشد. شکست جبران لاگ می‌شود (بدون اطلاعات کارت). باقی‌مانده: کرش دقیقاً بین کسر و ساخت (فقط بدون Transaction) یک کسر بدون درخواست می‌گذارد؛ شناسایی با کلید `withdrawal-debit:*` بدون `WithdrawalRequest`.
- F2: `idempotencyKey` اختیاری (۱۶–۶۴ نویسه). کلید سرور = `manual-adjust:<userId>:<key>`. بدون کلید = رفتار قبلی. UI برای هر تلاش کلید می‌سازد و روی خطای ۵xx/شبکه نگه می‌دارد.
- S2: HSTS و CSP عمداً اضافه نشد؛ HSTS با HTTPS در Nginx (فاز ۹)، CSP اول Report-Only (فاز ۹/۱۲).
- مورد `alreadyPaid` و کلیدهای Idempotency کسر/استرداد در `initiate-order-payment` در کد فعلی رفع‌شده‌اند (قبل از فاز ۵). این بخش از فهرست «باز» حذف شد.

### باز — نیازمند تصمیم Business (کد تغییر نکرده)
| # | مورد | شدت | پیشنهاد |
|---|------|-----|---------|
| D1 | ~~کد OTP فقط ۴ رقم~~ | ✅ اجرا شد در فاز ۵.۱ (۶ رقم) | — | ← بخش «فاز ۵.۱» |
| D2 | `appliedOperationKeys` بدون سقف رشد می‌کند و با هر خواندن کیف پول کامل بار می‌شود | Medium | نگه‌داشتن ۲۰۰ کلید آخر (`$slice`)؛ ردیف `WalletTransaction` محافظ قدیمی‌ها |
| D3 | حد درخواست OTP فقط روی شماره؛ IP ذخیره می‌شود ولی اعمال نمی‌شود؛ `x-forwarded-for` پشت Nginx قابل جعل | Medium | حد IP + Nginx که هدر را بازنویسی کند (فاز ۹) |
| D4 | ~~`needsManualReview` نامرئی~~ | ✅ نمای فقط‌خواندنی ساخته شد در فاز ۵.۱ | — | اقدام‌ها (تأیید/استرداد/تغییر وضعیت) **عمداً ممنوع**؛ ← بخش «فاز ۵.۱» |
| D5 | ادمین با `useWallet` در `payments/initiate` از کیف پول مشتری کسر می‌کند | Low | تصمیم Business |
| D6 | ثبت برداشت کلید Idempotency سمت کلاینت ندارد (دوبار کلیک = دو درخواست و دو کسر معتبر) | Medium | `clientRequestId` + Unique Index جزئی (تغییر Schema) |

### باز — Low/Medium بدون نیاز به تصمیم (برنامه مشخص)
- لاگ خطای پیامک ممکن است شماره موبایل را در متن sms.ir داشته باشد (Low). فاز ۱۲: فقط `name`/Status لاگ شود.
- بدون بررسی `Origin` روی POSTها (Low). کوکی `SameSite=Lax` فعلاً محافظ است. فاز ۱۲.
- Rate Limit فقط روی OTP؛ بقیه Routeها ندارند (Medium). فاز ۹ (Nginx `limit_req`).
- Claim کهنه (TTL دو دقیقه) در `initiate-order-payment`: با Timeout ۱۰ ثانیه عملاً بسته شد. Timeout خود Mongo باقی است (Low).
- شهر متعلق به استان در سرور اعتبارسنجی نمی‌شود (Low، از قبل).
- `claimFirstAdminSlot` بعد از شکست ساخت User قفل می‌ماند (Low، پذیرفته‌شده).

### ممیزی امنیتی — نتایج (از کد واقعی)
- Routeها: ۱۰۳ فایل. همه متدهای بدون Guard عمومی به‌طراحی‌اند (داده عمومی، Auth، Callback درگاه) یا با Secret/Token (Cron، لینک پرداخت).
- لینک پرداخت: توکن ۱۹۲ بیت تصادفی؛ `useWallet: false`.
- مالکیت منابع: `cart/items`، `addresses`، `reviews`، `notifications` به مالک محدودند. `payments/initiate` فقط `PAYMENTS_MANAGE`.
- کوکی: `HttpOnly`، `SameSite=Lax`، `Secure` در Production.
- HTML اعلان‌ها: `sanitize.ts` وجود دارد. `dangerouslySetInnerHTML` فقط در ۲ مکان اعلان.
- Regex جستجو Escape می‌شود.
- NOT VERIFIED: رفتار Rate Limit و Race با Mongo واقعی، SSL/TLS، CSP.

### وابستگی‌های Vercel (حذف نشده؛ فاز ۱۴/۱۵)
| مورد | نوع | جایگزین | فاز |
|------|-----|---------|-----|
| `VERCEL_URL` در `src/config/env.ts` (Fallback آدرس) | کد | `NEXT_PUBLIC_APP_URL` اجباری | ۹ (تنظیم) / ۱۵ (حذف) |
| `vercel.json` (۳ Cron) | تنظیم | systemd timer/crontab | ۸ (جایگزین) / ۱۵ (حذف) |
| `scripts/vercel-env-sync.sh`، `.env.vercel.local.example`، بخش README | اسکریپت/مستند | `.env.production.example` | ۹ / ۱۵ |
| تست‌های `wallet/__tests__/vercel-cron-schedule.test.ts` و `notifications/vercel-config.test.ts` (به `vercel.json` وابسته‌اند) | تست | با حذف `vercel.json` به تنظیم جدید Cron وصل شوند | ۸ / ۱۵ |

### وضعیت دروازه خروج فاز ۵
- Blocker باز: صفر. D1 و D4 در فاز ۵.۱ (تأیید مالک) اجرا و بسته شدند.

---

## فاز ۵.۱ — نهایی‌سازی فاز ۵ (Dec 2026، Branch `docker-migration`)

> فقط D1 و D4 طبق تصمیم مالک. D2، D3، D5 و D6 بدون تغییر باز ماندند (جدول بالا).
> محیط تست: Node 22 در Sandbox؛ تست Integration با Mongo واقعی NOT VERIFIED تا اجرای CI.

### D1 — OTP ۶ رقمی
- `src/lib/auth/otp-constants.ts`: تنها منبع طول (`OTP_LENGTH = 6`) و `OTP_CODE_REGEX`؛ بدون `env` تا کلاینت هم وارد کند. `otp.ts` همان را Re-export می‌کند.
- تولید: `crypto.randomInt` (CSPRNG)، رقم اول غیرصفر ← فضای ۹۰۰٬۰۰۰ حالت (قبلاً ۹٬۰۰۰).
- اعتبارسنجی سرور: `otpVerifySchema` (هر دو Route ورود و تغییر شماره). UI: `otp-login-form`، `change-phone-form` (Placeholder، `maxLength`، پیام، `autoComplete="one-time-code"`).
- بدون تغییر: انقضا ۱۲۰ ثانیه، Cooldown ارسال مجدد ۶۰ ثانیه، سقف ۵ درخواست در ساعت، سقف ۵ تلاش نادرست (شمارنده اتمیک فاز ۵). سیاست IP تغییر نکرد (D3، فاز ۹).
- اثر استقرار: OTPهای ۴ رقمی صادرشده قبل از Deploy تا ۲ دقیقه پس از آن توسط Schema رد می‌شوند (کاربر یک‌بار دوباره کد می‌گیرد).
- تست: `otp.test.ts`، `validations/auth.test.ts`، `otp-issue-consume.test.ts` (۱۰ مورد: صدور، Cooldown، سقف ساعتی، انقضا، مصرف یک‌باره، سقف تلاش، کد ۴ رقمی).
- E2E: انتخابگر Placeholder به ۶ خط‌تیره و کد منفی به `000000` تغییر کرد (اجرای Playwright: NOT VERIFIED).
- NOT VERIFIED: متن قالب پیامک در پنل sms.ir (اگر «۴ رقمی» نوشته، باید دستی اصلاح شود).

### D4 — نمای فقط‌خواندنی `needsManualReview`
- صفحه: `/dashboard/manual-review` (منو: «نیازمند بررسی دستی»). API: `GET /api/v1/reconciliation/manual-review` (فقط `GET`).
- دسترسی: `payments.read` **و** `wallet.manage` (ادمین و سوپرادمین؛ کارمند ۴۰۳). Query: `page`، `pageSize` (≤۵۰)، `kind`، `reason`؛ سقف پنجره ۱۰۰۰.
- فیلدهای حساس (`cardPan`، `gatewayToken`، `processingToken`) با `select` صریح هرگز خوانده نمی‌شوند.
- پنج محل ثبت و نحوه نمایش:

| # | کالکشن | تولیدکننده | دلیل (`reconciliationNote`) | فیلدهای نمایش |
|---|--------|-----------|------------------------------|----------------|
| 1 | Payment | `process-gateway-callback` | `digital_receipt_already_used` | مبلغ، سهم کیف پول، شماره سفارش، درگاه، شناسه تراکنش، رسید دیجیتال، زمان‌ها |
| 2 | Payment | `process-gateway-callback` | `gateway_reported_failure_unconfirmed (code …)` | همان + کد/پیام خطا در یادداشت |
| 3 | WalletTopup | `process-topup-callback` | `digital_receipt_already_used` | مبلغ، کاربر (نام/موبایل)، درگاه، رسید، تعداد تلاش |
| 4 | WalletTopup | `process-topup-callback` | `gateway_reported_failure_unconfirmed (code …)` | همان + آخرین بررسی خودکار |
| 5 | WalletTopup | `reconcile-topups` (Cron) | `unverified_after_max_age` | مبلغ، کاربر، تعداد تلاش، سن رکورد |

- رکورد علامت‌خورده با دلیل ناشناخته یا بدون یادداشت با دلیل «other» نمایش داده می‌شود (هیچ رکوردی پنهان نمی‌ماند). فیلدی که در داده نیست، نمایش داده نمی‌شود.
- **ممنوع و اثبات‌شده با تست:** تأیید عملیات، استرداد، تغییر وضعیت، حذف، اجرای دوباره. سرویس/Route/UI هیچ API نوشتن ندارند و هیچ ماژول `@/lib/wallet|payment` وارد نمی‌کنند؛ Fake Store هر نوشتن را ثبت و رد می‌کند.
- تست: `reconciliation/__tests__/manual-review.test.ts` (پوشش هر پنج منبع، فیلتر، صفحه‌بندی، مجوز، Drift با پنج تولیدکننده، فقط‌خواندنی رفتاری) و `manual-review-readonly.test.ts` (ایستا).
- ریسک باقی‌مانده: `Payment` برای `needsManualReview` ایندکس ندارد؛ کوئری Collection Scan می‌زند (ادمین‌محور و کم‌تکرار؛ ایندکس جزئی نیاز به تأیید Schema در فاز بعد دارد). ادغام دو کالکشن با پنجره محدود (۱۰۰۰) است.
- NOT VERIFIED: رفتار Regex/ایندکس روی Mongo واقعی، ظاهر UI در مرورگر (فقط Build و تست منطق).

---

## فاز ۶ — MongoDB روی VPS (Dec 2026، Branch `docker-migration`)

> وضعیت: همه چیز روی **Docker واقعی و Mongo 8.0.4 واقعی در CI (Node 24)** تأیید شد. اجرا روی خود VPS با ترمینال مالک است: **NOT VERIFIED** تا خروجی `scripts/vps/mongo-verify.sh` برسد.
> هیچ سرویس Production به این Mongo وصل نیست. به `main`، دیتابیس زنده و DNS دست نخورد.
> راهنمای گام‌به‌گام: `docs/MONGO-VPS-RUNBOOK.md`.

### معماری
- `docker-compose.mongo.yml`: سرویس `mongo` با Image پین‌شده `mongo:8.0.4` (روی VPS با Mirror آروان و بعد پین Digest با `mongo-setup.sh --pin-digest`).
- `--auth` + `--keyFile` + Replica Set تک‌نود `rs0`. Member: `mongo:27017`.
- **بدون `ports:`**. شبکه `storefront_db` با `internal: true` (نه انتشار پورت، نه اینترنت خروجی). برنامه (فاز ۹) به همین شبکه وصل می‌شود.
- کانتینر: `user 999:999`، `read_only`، `cap_drop ALL`، `no-new-privileges`، `mem_limit`، `tmpfs /tmp`، `restart: unless-stopped`، `stop_grace_period 60s`، Healthcheck واقعی (`hello`: PRIMARY از `rs0`).
- Volume: `storefront_mongo_data` و `storefront_mongo_config` (نام‌دار؛ مستقل از کانتینر). Oplog: ۱۰۲۴ MB.
- Secrets روی VPS: `/opt/storefront/secrets/` (۰۷۰۰): `mongo-keyfile` (999:999، ۰۴۰۰) و `mongo.secrets.env` (۰۶۰۰، رمزهای تصادفی ۳۲ نویسه). مقدارهای غیرمحرمانه: `/opt/storefront/mongo.compose.env`. هیچ رمزی در Git، Compose، Env کانتینر یا Log نیست.
- `docker-compose.mongo.ci.yml`: فقط CI (انتشار روی `127.0.0.1` برای Runner). هرگز روی VPS.

### کاربران و دسترسی (Bootstrap ایدمپوتنت: `docker/mongo/bootstrap.js`)
| کاربر | نقش | دسترسی |
|-------|-----|--------|
| `mongo_root` | `root` | فقط مدیریت/تمرین؛ برنامه هرگز استفاده نمی‌کند |
| `storefront_app` | `storefrontApp` (سفارشی) | فقط DB برنامه: `find insert update remove createCollection createIndex listCollections listIndexes collStats dbStats killCursors`. بدون Drop/Rename/کاربر/DB دیگر/admin/serverStatus |
| `storefront_backup` | `backup` (داخلی) | خواندن؛ `mongodump --oplog` کل Instance کار می‌کند؛ نوشتن/ساخت Index/حذف رد می‌شود |
- اثبات (۳۰ بررسی مثبت/منفی، `docker/mongo/verify-access.js`، در CI و Sandbox): بدون ورود هیچ چیز؛ Transaction کاربر برنامه Commit و Rollback می‌شود؛ ارتقای دسترسی رد می‌شود.
- **همه تست‌های Integration (۴۶ + ۳ سبد) با کاربر `storefront_app` پاس شدند.** تنها چیزی که رد شد `serverStatus` در کد *تست* بود (شمارنده Transaction)؛ تست‌ها حالا از اتصال نظارتی جدا (`INTEGRATION_STATS_URI`) می‌خوانند.

### اندازه Cache (از RAM واقعی، نه حدس)
- `scripts/vps/mongo-sizing.sh`: `budget = RAM − OS(1024) − app(1536) − edge(512) − mongod دیگر روی میزبان`؛ `cache = floor_0.25( 0.5 × (budget − 1 GiB) )`؛ `mem_limit = cache + 1 GiB`. تست با `/proc` ساختگی: `scripts/vps/test-mongo-sizing.sh` (۶ سناریو، با اعداد VPS).
- روی VPS (۹.۷ GiB): اگر `mongod` میزبان Cache تنظیم‌شده نداشته باشد، تا ≈۴.۳۵ GB رشد می‌کند و حالت محافظه‌کارانه فقط **۰.۲۵ GB** برای Mongo جدید می‌گذارد. با `MONGO_SIZING_MODE=measured` (RSS فعلی) بیشتر می‌شود. **تصمیم مالک لازم است** بعد از دیدن خروجی واقعی اسکریپت (محدود کردن `mongod` میزبان، آزاد کردن RAM یا افزودن RAM).

### Transaction — یافته و اصلاح
- **باگ (روی Mongo واقعی بازتولید شد):** `runInTransaction` هر خطای `code === 20` را «Standalone» فرض می‌کرد و تابع را **بدون Session دوباره اجرا می‌کرد** (۲ بار اجرا، اثر ماندگار خارج از Transaction).
- **اصلاح:** Fallback فقط با پیام مشخص Standalone **و** Topology بدون Replica Set؛ در هر حالت دیگر Rollback و بالا رفتن خطا؛ تشخیص Topology ناموفق = Fail-closed. با `REQUIRE_MONGO_TRANSACTIONS=1` (برای Production) هیچ Fallback‌ای نیست. تست: `transaction.test.ts` (۷) و `transaction-no-fallback.itest.ts` (۴، Mongo واقعی).
- **ارزیابی مجدد ریسک پذیرفته‌شده فاز ۵ (کرش بین کسر و ثبت برداشت):** `withdrawal.itest.ts` (۶، Mongo واقعی): کسر و درخواست در یک Transaction؛ ValidationError واقعی و خطای دلخواه بعد از کسر ⇒ Rollback کامل؛ Transaction رهاشده و **`kill -9` واقعی وسط Transaction** ⇒ هیچ کسر یا درخواستی ماندگار نمی‌شود. بعد از کرش، نوشتن بعدی روی همان سند: ۶ ms (Mongo 8.3.7) و ۱ ms (8.0.4 در CI). **نتیجه: ریسک روی Replica Set بسته است**؛ باقی‌مانده فقط Standalone بدون `REQUIRE_MONGO_TRANSACTIONS`.

### تمرین Migration/Restore (فقط داده مصنوعی)
- `scripts/mongo/rehearse.sh` (+ `docker/mongo/*.js`): Seed مصنوعی (۴۳ Collection، ۸۲ Index، ۱۰۷۸ سند؛ فارسی، انواع عددی، تاریخ، ObjectId) ← پیش‌بررسی Index و تکراری‌ها ← Manifest (کاربر Backup) ← `mongodump` ← `mongorestore` ← مقایسه ← **تست منفی** (خرابی عمدی باید شناسایی شود).
- مقایسه: تعداد دقیق هر Collection، امضای Indexها، ۳ سند اول و آخر، و **چک‌سام SHA-256 کل محتوای هر Collection** (`dbHash` استفاده نشد: نقش `backup` آن را ندارد و روی Atlas رایگان نیست).
- نتیجه CI (Mongo 8.0.4): `collections_ok=43/43`، ۱۰۷۸ سند، ۲۵۸ نمونه، ۴۳ چک‌سام برابر، `RESULT: IDENTICAL`؛ تست منفی ۶ تفاوت را گرفت. Dump ۰.۲ s، Restore ۱.۱ s (حجم مصنوعی کوچک؛ زمان Cutover واقعی باید روی نسخه تمرینی داده واقعی اندازه‌گیری شود).
- Guardهای سخت: `REHEARSAL=1`؛ Atlas/SRV همیشه رد؛ نام DB باید `*_rehearsal_src` / `*_rehearsal_dst` باشد؛ رمز Dump/Restore فقط از فایل ۰۶۰۰ در `tmpfs` (نه argv).

### Indexها
- فایل طلایی `docker/mongo/schema-indexes.json` از مدل‌های واقعی (۴۳ Collection، ۲۹ Unique) با تست Drift (`schema-indexes.test.ts`). منبع Seeder و `check-indexes.js`.
- `WalletTransaction.idempotencyKey` = Unique **جزئی** فقط برای String (`$type: string`)؛ چند سند بدون کلید مجازند (اثبات‌شده).
- پیش‌بررسی تکراری قبل از Unique Index: `check-indexes.js` (روی Mongo واقعی: `digitalReceipt` و `idempotencyKey` تکراری را می‌گیرد و اسناد بدون کلید را درست نادیده می‌گیرد).
- `autoIndex`: `connect.ts` پیش‌فرض Mongoose (روشن) را دارد؛ برنامه با `createIndex` در Startup ساخته می‌شود (نقش برنامه آن را دارد). پیشنهاد (بدون تغییر): بعد از Restore داده واقعی، `check-indexes.js` اجرا شود.

### پیشنهادها (تغییر داده نشد؛ نیازمند تأیید)
- `Payment.needsManualReview`: ایندکس ندارد ⇒ نمای D4 روی `payments` Collection Scan می‌زند. پیشنهاد: Index جزئی `{needsManualReview:1, updatedAt:-1}` با `partialFilterExpression {needsManualReview:true}` (مثل `wallettopups`).
- پنجره ۱۰۰۰ رکوردی D4: برای صف بزرگ‌تر، صفحه‌بندی با Cursor (`updatedAt`,`_id`) به‌جای `skip` پنجره‌ای.

### وضعیت CI و Preflight
- CI شاخه روی Node 24: `quality`، `integration` (Mongo 8.0.4 واقعی)، `mongo-compose` (Compose واقعی) و `image` سبز.
- ۳ تست Skip‌شده: `get-or-create-cart.integration.test.ts` (نیاز به `CART_INTEGRATION_MONGODB_URI`)؛ در CI و Compose اجرا و ۳/۳ پاس شد.
- **دو شکست CI فاز ۵ پیدا و رفع شد:** (۱) Gitleaks: UUID فیکسچر در تست با نام `KEY` ← مثبت کاذب؛ تست اصلاح و `.gitleaksignore` با دو اثر انگشت بازبینی‌شده. (۲) Trivy: CVE تازه `zlib1g` چون کش GHA لایه `apt-get upgrade` را قدیمی نگه می‌داشت ← `ARG APT_REFRESH` روزانه.
- `npm audit` همین Branch: وابستگی‌های Production **۰**؛ همه (کل درخت): ۱ Critical (`cross-spawn`)، ۳ High (`brace-expansion`، `js-yaml`، `vite`)، ۹ Moderate؛ همه ابزار Dev (Lint/Test). عدد ۴۴ Dependabot مربوط به Branch پیش‌فرض است و تعمیم داده نشد. وابستگی‌ای به‌روز نشد.

### باقی‌مانده / NOT VERIFIED
- اجرای `mongo-setup/bootstrap/verify` روی خود VPS (شامل Cache واقعی، شبکه واقعی، Mirror آروان، Pin Digest).
- Persistence بعد از **Reboot کامل VPS** یا Restart Docker (عمداً اجرا نمی‌شود؛ برنامه Production هم Restart می‌شود).
- زمان Dump/Restore روی داده واقعی/تمرینی بزرگ.
- هیچ تماس با Atlas یا Production.

---

## فاز ۶ — MongoDB روی VPS (Dec 2026، Branch `docker-migration`)

> وضعیت: **کد، Compose و اسکریپت‌ها آماده و روی Docker واقعی (CI، `mongo:8.0.4`، Node 24) تأیید شده‌اند.**
> اجرا روی خودِ VPS با ترمینال مالک است (Runbook: `docs/MONGO-VPS-RUNBOOK.md`) و تا چسباندن خروجی آن **NOT VERIFIED** است.
> هیچ سرویسی به این Mongo وصل نشده؛ Atlas/Production دست نخورده. دادهٔ Atlas طبق تصمیم مالک به VPS منتقل نمی‌شود؛ Cutover جداگانه است. پیاده‌سازی محلی فاز ۷ در ادامه ثبت شده.

### ساخته‌شده
- `docker-compose.mongo.yml`: Image پین‌شده (`MONGO_IMAGE`)، `--auth`، `--keyFile`، `rs0` تک‌نود، **بدون `ports:`**، شبکه `storefront_db` با `internal: true`، Volume نام‌دار `storefront_mongo_data`، کاربر `999:999`، `cap_drop: ALL`، `read_only`، `no-new-privileges`، `mem_limit`، Healthcheck واقعی (فقط وقتی PRIMARY `rs0` است)، `restart: unless-stopped`.
- `docker-compose.mongo.ci.yml`: فقط CI (انتشار روی `127.0.0.1`). هرگز روی VPS.
- `scripts/vps/mongo-sizing.sh`: `wiredTigerCacheSizeGB` را از RAM واقعی و `mongod`های دیگر میزبان محاسبه می‌کند (همه ورودی‌ها چاپ می‌شود). تست فرمول: `test-mongo-sizing.sh`.
- `scripts/vps/mongo-setup.sh`: Keyfile (`400`، `999:999`)، رمزهای تصادفی (`600`، root)، `mongo.compose.env` (غیر Secret). ایدمپوتنت؛ رمزی چاپ نمی‌کند.
- `scripts/vps/mongo-bootstrap.sh` + `docker/mongo/bootstrap.js`: `rs.initiate`، کاربر Root، نقش حداقلی `storefrontApp`، کاربر `storefront_app` و `storefront_backup`. رمزها فقط از stdin. ایدمپوتنت (همگام‌سازی رمز/نقش)؛ با رمز Root اشتباه FATAL.
- `scripts/vps/mongo-verify.sh [--persistence]`: سخت‌سازی (پورت، شبکه، مجوز فایل‌ها، Capability)، حقایق Runtime، دسترسی‌ها، Transaction/Rollback، و Persistence.
- `scripts/mongo/rehearse.sh`: تمرین Migration (Seed مصنوعی ← پیش‌بررسی ← Manifest ← `mongodump` ← `mongorestore` ← مقایسه ← تست منفی). Guard: Atlas/SRV رد می‌شود؛ نام DB باید `*_rehearsal_src/dst`.
- `docker/mongo/*.js` (mongosh): `seed-synthetic`، `check-indexes`، `migrate-manifest` (شمارش، Index، نمونه‌ها، **sha256 کل محتوا**)، `verify-access`، `runtime-facts`، `marker`، `damage-copy`.
- `docker/mongo/schema-indexes.json` (فایل طلایی از مدل‌های واقعی؛ تست Drift در `src/models/__tests__/schema-indexes.test.ts`): ۴۳ Collection، ۸۲ Index، ۲۹ Unique.
- CI: Job `mongo-compose` (`scripts/ci/mongo-compose.sh`) روی Docker واقعی.

### نقش‌ها
- `storefrontApp` (سفارشی): `find, insert, update, remove, createCollection, createIndex, listCollections, listIndexes, collStats, dbStats, killCursors` فقط روی DB برنامه. **رد می‌شود:** `drop*`، `rename*`، DBهای دیگر، `admin`/`local`، ساخت کاربر، افزایش دسترسی، `serverStatus`.
- `storefront_backup`: نقش داخلی `backup` (فقط‌خواندنی؛ `mongodump --oplog` کل Instance تأیید شد). **رد می‌شود:** نوشتن، `createIndex`، `drop`، ساخت کاربر. `dbHash` را ندارد؛ مقایسه با sha256 سمت کلاینت انجام می‌شود.

### کشف و رفع باگ (اول بازتولید روی Mongo واقعی)
- `runInTransaction` هر خطای `code === 20` را «Mongo Standalone» می‌پنداشت و تابع را **دوباره بدون Session** اجرا می‌کرد (روی `rs0` اجرا ۲ بار، اثر ناقص ماندگار). اکنون: Fallback فقط با پیام مشخص Standalone **و** Topology غیر Replica Set؛ با `REQUIRE_MONGO_TRANSACTIONS=1` (Production) هرگز؛ تشخیص ناموفق = Fail-closed. تست: `transaction-no-fallback.itest.ts` (Mongo واقعی) و `db/transaction.test.ts`.
- ریسک پذیرفته‌شده فاز ۵ (کرش بین کسر و ثبت برداشت): با `rs0` بسته شد. `withdrawal.itest.ts`: Commit واقعی، `ValidationError` واقعی بعد از کسر، Transaction رهاشده و `kill -9` واقعی پروسه وسط Transaction ← صفر اثر ماندگار. اندازه‌گیری: بعد از کرش، نوشتن روی همان سند ۱ تا ۶ ms معطل شد (۸.۰.۴ و ۸.۳.۷).
- CI فاز ۵: Gitleaks (فیکسچر تست با نام `KEY`، مثبت کاذب؛ `.gitleaksignore` با اثر انگشت بازبینی‌شده) و Trivy (لایه `apt-get upgrade` از کش GHA قدیمی می‌ماند ← `ARG APT_REFRESH` روزانه).

### نتایج Mongo واقعی (CI، `mongo:8.0.4`)
- Replica Set `rs0`: ۱ عضو، PRIMARY؛ `authorization` فعال؛ `keyFile` فعال؛ Cache 0.50 GiB (برابر مقدار تنظیمی)؛ Oplog 1024 MB.
- Persistence: `docker restart`، Stop/Start، کرش (SIGKILL از میزبان؛ Docker خودش دوباره بالا آورد)، بازسازی کانتینر ← داده سالم.
  نکته: `docker kill` برای Docker «توقف دستی» است و سیاست Restart را اعمال نمی‌کند؛ کرش واقعی (OOM) اعمال می‌کند.
- همه تست‌های Integration (۸ فایل) با کاربر **حداقلی** `storefront_app` (نه Root).
- تمرین Migration (داده مصنوعی ۱٬۰۷۸ سند): ۴۳/۴۳ Collection یکسان؛ شمارش، Indexها، ۲۵۸ سند نمونه و sha256 هر ۴۳ Collection برابر؛ تست منفی هر سه نوع خرابی را شناسایی کرد.

### Index
- `WalletTransaction.idempotencyKey`: Unique **جزئی** (`$type: string`) تأیید شد؛ چند سند بدون کلید مجازند.
- پیش‌بررسی تکراری برای هر ۲۹ Unique Index (با احترام به `partialFilterExpression`). ابزار روی داده تکراری عمدی تست و درست گزارش داد.
- `autoIndex`: Mongoose پیش‌فرض (روشن)؛ برنامه با `createIndex` نقش خود Index می‌سازد (تأیید شد).
- **پیشنهاد (اعمال نشده، نیازمند تأیید):** Index جزئی `{needsManualReview:1, updatedAt:-1}` روی `payments` (مشابه `wallettopups`)؛ سقف پنجره ۱۰۰۰ نمای D4 با صفحه‌بندی Cursor. فعلاً کوئری `payments` Collection Scan است.

### باز / NOT VERIFIED
- اجرای کل Runbook روی VPS (پورت‌ها، شبکه، مجوز، Cache از RAM واقعی، Persistence، Reboot).
- **تصمیم Cache:** اگر `mongod` میزبان تنظیم Cache ندارد، در حالت محافظه‌کارانه فقط ۰.۲۵ GB می‌ماند (اعداد واقعی را `mongo-sizing.sh` روی VPS می‌دهد).
- Reboot کامل VPS و Restart خود Docker (برنامه Production را هم Restart می‌کند؛ در پنجره تعمیر).
- نسخه Sandbox (8.3.7) با Production (8.0.4) فرق دارد؛ شواهد رسمی از CI روی 8.0.4 است.
- تصمیم‌های بازِ D2، D3، D5، D6 دست‌نخورده.

## فاز ۷ — پیاده‌سازی محلی FTP ParsPack (Dec 2026) — منسوخ؛ کد FTP حذف شده است

> وضعیت: **کد روی checkout محلی `docker-migration` در حال آماده‌سازی است؛ هنوز Commit/Push/Deploy نشده و هیچ دستور FTP یا تغییری روی VPS انجام نشده است.**

- تصمیم مالک: Cloudinary و MongoDB Atlas فقط داده‌های ساختگی/بی‌ارزش دارند؛ هیچ تصویر، فایل یا سند قدیمی منتقل نمی‌شود. DB مقصد تازه می‌ماند.
- UIها از مسیر امضای Cloudinary به `POST /api/v1/uploads` منتقل شده‌اند. Route، قبل از خواندن بدنه، Permission/خریدار واجدشرایط را بررسی می‌کند؛ کل درخواست و فایل ۱۰ MiB سقف دارند؛ `sharp` فرمت واقعی را decode، ابعاد را محدود، EXIF را حذف و WebP تولید می‌کند.
- `basic-ftp` به ParsPack FTP ساده وصل می‌شود؛ timeout پانزده ثانیه، logging خاموش، فایل با UUID و پسوند WebP ابتدا با نام موقت فرستاده و بعد rename می‌شود. حساب FTP اختصاصی آماده است، اما آدرس سرور، مسیر مقصد و ورود/آپلود واقعی هنوز از ترمینال VPS تأیید نشده‌اند.
- متغیرهای Runtime: `FTP_HOST`, `FTP_PORT`, `FTP_USER`, `FTP_PASSWORD`, `FTP_ROOT_DIR`, `FTP_PUBLIC_BASE_URL`. رمز و فایل‌ها روی FTP بدون رمزنگاری منتقل می‌شوند (ریسک پذیرفته‌شده طبق تصمیم میزبانی). اعتبارنامه‌ها در Git/Chat وارد نشوند.
- Review images: مسیر شخصی، وجود فایل روی FTP، decode سروری و نسبت ۳:۴ دوباره بررسی می‌شود؛ حذف Review پاک‌سازی Best-effort دارد. حذف محصول همچنان Soft Delete است و تصویر را نگه می‌دارد.
- Blur placeholder روی سرور ساخته می‌شود؛ نمایش عمومی از `media.saghatchi.ir` با HTTPS انجام می‌شود. تطبیق مسیر FTP با Document Root سایت و دریافت واقعی HTTPS هنوز NOT VERIFIED است.
- TypeScript `npm run typecheck` موفق شد. تست‌ها عمداً اجرا نشده‌اند. برای عبور CI و ورود به Deploy، تست‌های پروژه، Lint، Build و اسکن Image باید کامل شوند.

---

## فاز ۸.۱ — اصلاح بازبینی فاز ۸: Cron و Warm-up (Dec 2026، `docker-migration`)

### تغییر طراحی
- Jobها دیگر با Node میزبان اجرا نمی‌شوند. `scripts/vps/cron-run.sh <job>` دستور `docker exec -i storefront-app node - <job> < run-cron.mjs` را اجرا می‌کند. `CRON_SECRET` از محیط خود Container خوانده می‌شود: روی میزبان هیچ `--env-file` یا Secret لازم نیست و Node روی VPS لازم نیست.
- یک قفل `flock` مشترک برای همه Jobها. قفل پر = «skipped»: لاگ Warning، فایل وضعیت `skipped`، خروج ۰ (شکست حساب نمی‌شود).
- هر اجرا فایل وضعیت می‌نویسد: `/var/lib/storefront/cron/<job>.status` (`ok|fail|skipped <UTC> <job>`) و در موفقیت `<job>.last-success` (برای مانیتورینگ فاز ۹).
- شکست: Unit با `OnFailure=storefront-cron-failed@%i.service` → `scripts/vps/cron-failed.sh` خط `crit` در journal می‌نویسد و اگر `/opt/storefront/alert-hook.sh` اجرایی باشد آن را با `cron-failed <job>` صدا می‌زند. **هشدار SMS/ایمیل واقعی هنوز وصل نیست** (هزینه دارد و تأیید مالک می‌خواهد؛ فاز ۹ به همین Hook وصل می‌شود).
- Timer آشتی‌سازی TopUp حالا `Persistent=true` است (تکرارپذیر). Timerهای اعلان عمداً `Persistent=false` هستند (اجرای دیرهنگام = اعلان در ساعت نامناسب).
- نصب: `sudo bash scripts/vps/install-cron.sh` (`--dry-run`، `--uninstall`، تکرارپذیر). Unitها `systemd-analyze verify` شدند.
- Secretها: `sudo bash scripts/vps/ensure-secrets.sh` مقدارهای `CRON_SECRET` و `WARMUP_SECRET` را اگر نبودند تولید می‌کند (چاپ نمی‌کند، مقدار موجود را عوض نمی‌کند). بعدش Container باید دوباره ساخته شود (دستور بالای اسکریپت).
- Warm-up: `scripts/vps/warmup.sh` (همان روش `docker exec`) در انتهای `update.sh` بعد از Deploy سالم اجرا می‌شود. نبودن `WARMUP_SECRET` = Skip با پیام؛ شکست Warm-up = هشدار، نه Rollback.
- `run-cron.mjs` و `warmup.mjs` فقط به Loopback وصل می‌شوند (`CRON_BASE_URL`/`WARMUP_BASE_URL` فقط برای تست و فقط Loopback).
- **Nginx (فاز ۹):** مسیر `/api/internal/*` و `/api/v1/cron/*` باید از بیرون بسته شوند.

### تست‌ها (اجرا شده)
- Unit: Route Warm-up (۸ مورد: فقط POST، ۴۰۴ برای Host غیر Loopback قبل از Secret، ۵۰۳ بدون Secret، ۴۰۱ برای Secret غلط/هم‌طول/بدون Bearer، شش مسیر ثابت، ۵۰۳ وقتی Mongo آماده نیست و هیچ صفحه‌ای Fetch نمی‌شود، رد صفحهٔ خطا/Redirect/غیر HTML/پوسته خالی، اجرای دوباره).
- اسکریپت‌ها با سرور HTTP جعلی و `docker` جعلی (۲۵ مورد): `run-cron.mjs`، `warmup.mjs`، `cron-run.sh` (موفق، شکست، Container خاموش، قفل پر، اجرای دوباره، نام نامعتبر)، `cron-failed.sh` (Hook)، `warmup.sh`، `install-cron.sh` (نصب/تکرار/حذف/Dry-run)، زمان Timerها (۰۶:۳۰، ۰۷:۳۰، ۰۳:۰۰ UTC).
- Runtime واقعی Next (`next start`) بدون Mongo: Warm-up GET=405، Host عمومی=404، بدون/غلط Secret=401، Secret درست ولی DB قطع=503؛ Cron بدون/غلط Secret=401؛ `run-cron.mjs` و `warmup.mjs` با DB قطع خروج ۱؛ Secret در لاگ سرور نیامد.
- سناریوی CI `scripts/ci/cron-scenario.sh` (Image واقعی + Mongo واقعی، Wrapperهای واقعی با `docker exec`، هر Job دو بار، Warm-up ۶ صفحه، Host عمومی=۴۰۴، بدون Secret در لاگ) به `ci.yml` اضافه شد.

### NOT VERIFIED
- اجرای Timerها زیر systemd واقعی روی VPS (فقط `systemd-analyze verify` و تست Wrapper).
- مسیر مثبت Warm-up/Cron با Mongo واقعی تا وقتی سناریوی CI سبز نشود (پایین Commit را ببین).
- دروازه خروج فاز ۸ («هر Job یک‌بار روی VPS موفق اجرا شود») فقط با اجرای مالک روی VPS بسته می‌شود.
- هشدار واقعی SMS/ایمیل.

## فاز ۷.۱ — اصلاح بازبینی فاز ۷ (Dec 2026، Branch `docker-migration`)

> بازبینی مالک روی کد فاز ۷ هشت ایراد پیدا کرد. موارد ۱ تا ۶ در کد رفع شدند؛ موارد ۷ و ۸ تصمیم/اجرای VPS هستند.

### رفع‌شده در کد
- **پاک‌سازی فایل:** `src/lib/media/cleanup.ts` بعد از **موفقیت** ذخیره در DB، فایل جایگزین‌شده یا حذف‌شده را از FTP پاک می‌کند (Best-effort؛ خطا فقط Warn می‌دهد، عملیات ادمین شکست نمی‌خورد). وصل به: Banner، Bank، Brand (ویرایش/حذف)، Category (ویرایش/حذف، شامل فرزندان)، Product (ویرایش: فقط تصویر حذف‌شده)، Notification (`imageUrl` و تصاویر داخل HTML؛ ویرایش/حذف پیش‌نویس). حذف Product همچنان Soft Delete است و تصویر را نگه می‌دارد.
- **FTP:** سقف ۴ اتصال هم‌زمان؛ `removeMedia` برای فایل ناموجود خطا نمی‌دهد؛ `removeManyMedia` با یک اتصال.
- **Rate Limit آپلود:** در حافظه، به‌ازای کاربر؛ ادمین ۶۰ و خریدار (تصویر نظر) ۱۰ آپلود در ۱۰ دقیقه؛ پاسخ ۴۲۹ با `Retry-After`. با Restart صفر می‌شود (یک Container).
- **FTPS اختیاری:** `FTP_SECURE=none|explicit` (پیش‌فرض `none`) و `FTP_TLS_REJECT_UNAUTHORIZED` (پیش‌فرض `true`). با اسکریپت `scripts/vps/ftp-probe.sh` روی VPS تست می‌شود؛ فقط‌خواندنی (نوشتن فقط با `--write-test`)، رمز چاپ نمی‌شود.
- **گزارش فایل یتیم:** `scripts/ops/media-orphans.mjs` پیش‌فرض **Dry-run** است. حذف فقط با `--apply`، فقط فایل بدون ارجاع در هیچ Collection و قدیمی‌تر از `--older-than-hours` (پیش‌فرض ۲۴). فایل با سن نامعلوم هرگز حذف نمی‌شود. تصمیم مالک «بدون پاک‌سازی خودکار داده قدیمی Cloudinary» دست‌نخورده است: این اسکریپت دستی است و روی داده قدیمی اجرا نشده.
- **Cloudinary:** از `scripts/ci/runtime-smoke.sh` هم حذف شد؛ الگوهای نشت Secret برای `FTP_*`، `WARMUP_SECRET`، `CRON_SECRET` اضافه شد.
- **تصمیم نام فیلد:** `publicId` (و `imagePublicId`، `logoPublicId`) **تغییر نام نمی‌دهد**. دلیل: DB تازه است ولی تغییر نام به ده‌ها فایل و Validation دست می‌زند و سود عملی ندارد. مالک اگر خواست، جدا درخواست دهد.

### تست‌ها (اجرا شده)
- Unit: `ftp-storage` (Mock `basic-ftp`)، `cleanup`، `upload-limit`، `orphans`، Route آپلود (فایل مخرب `.php` با نام `.png`، SVG، HTML، Pixel-bomb، بیش از ۱۰ MB، EXIF، نسبت ۳:۴، ۵۰۳ هنگام قطع FTP، ۴۲۹)، سیم‌کشی پاک‌سازی در Routeها.
- **FTP واقعی** (`npm run test:ftp`، سرور محلی `pyftpdlib`، فایل `*.ftptest.ts`): آپلود/خواندن، جایگزینی (فایل قدیمی پاک)، حذف فایل ناموجود، ۱۲ آپلود هم‌زمان، سقف اندازه خواندن. روی FTP ساده و روی FTPS صریح (گواهی خودامضا: با اعتبارسنجی **رد**، با `FTP_TLS_REJECT_UNAUTHORIZED=false` قبول).

### NOT VERIFIED
- هر چه فقط روی ParsPack واقعی قابل اثبات است: ورود، مسیر `FTP_ROOT_DIR` نسبت به Document Root، دریافت HTTPS از `media.saghatchi.ir`، پشتیبانی واقعی FTPS و اعتبار گواهی (بیرون از `ftp-probe.sh` روی VPS روشن نمی‌شود).
- اجرای `media-orphans.mjs` روی Mongo و FTP واقعی (فقط منطق Unit-test شده).
- نمایش UI در مرورگر.

## فاز ۶.۱ — VPS Preflight و آمادگی نهایی (Dec 2026، Branch `docker-migration`)

> فقط بررسی، تحلیل و آماده‌سازی. هیچ تغییری روی VPS، Production یا دیتابیس زنده. من به VPS دسترسی ندارم؛ بخش‌های «روی VPS» با ترمینال مالک اجرا می‌شوند (`docs/MONGO-VPS-RUNBOOK.md`).

### ساخته‌شده
- `scripts/vps/preflight.sh`: گزارش **فقط‌خواندنی** VPS (سیستم، RAM، `mongod` میزبان فقط از `/proc`/Config/حجم داده، Docker، دیسک، شبکه، Firewall، پورت‌ها، Mirror). Pull نمی‌کند، چیزی نمی‌سازد. تست: `test-preflight-mirror.sh` (Registry ساختگی)؛ CI آن را روی Docker و Docker Hub واقعی اجرا و «هیچ تغییری در Docker نداد» را ثابت می‌کند.
- `mongo-sizing.sh`: حالت `bounded` (سقف = ۴× حجم داده + ۰.۵ GiB) کنار `conservative` (پیش‌فرض) و `measured`. فرمول با اعداد VPS تست شده (۸ سناریو).
- باگ رفع‌شده: `mongo-setup.sh --resize` پین Digest و Mirror را به `mongo:8.0.4` برمی‌گرداند. اکنون Image حفظ می‌شود مگر `--version/--registry` صریح باشد. تست: `test-mongo-setup.sh` (۱۲ مورد).
- `docker/mongo/cleanup-rehearsal.js`: فقط DBهای `*_rehearsal_src/dst` (پیش‌فرض فقط فهرست).
- `docs/MONGO-VPS-RUNBOOK.md`: مراحل A تا J با «تغییر روی VPS»، معیار توقف و بازگشت.
- `src/test/integration/manual-review.itest.ts`: نمای D4 روی **Mongo واقعی** (Regex، `$not`، Sort، Count) ۶/۶.

### وضعیت D1 و D4 (فاز ۵.۱)
- **D1 (OTP ۶ رقمی): کامل.** `OTP_LENGTH=6` یک منبع؛ ۴۴ تست؛ E2E در CI با Placeholder ۶ خط‌تیره پاس. باقی: متن قالب پیامک در پنل sms.ir (NOT VERIFIED).
- **D4 (نمای فقط‌خواندنی): کامل در کد.** ۴۰ تست Fake + ۶ تست Mongo واقعی، Build، مسیر در منو. باقی: نمایش در مرورگر (NOT VERIFIED).

### تحلیل پیشنهادها (اندازه‌گیری روی Mongo واقعی؛ اعمال نشده)
- **Index `payments`** (۲۰۰ هزار سند، ۲۰ علامت‌دار): `find` نمای D4 ۱۲۸ ms ← ۴.۶ ms؛ ۸ شمارش خلاصه ۷۸۶ ms ← ۱۸ ms؛ Index ۲۰ KB. فقط طرح `{needsManualReview:1, updatedAt:-1, _id:-1}` با `partialFilterExpression:{needsManualReview:true}` کمک می‌کند؛ طرح بدون `needsManualReview` در کلید برای شمارش‌ها بی‌اثر بود.
- **Cursor Pagination:** با Index، پنجره ۱۰۰۰ ارزان است (حداکثر ۲٬۰۰۰ سند). اولویت پایین؛ فقط اگر علامت‌دارها از ۱۰۰۰ بگذرند (که خودش حادثه است).
- **`autoIndex`:** با داده تکراری، ساخت Unique Index با `E11000` رد می‌شود و **بی‌صدا** می‌ماند: Index وجود ندارد و DB سومین تکراری را می‌پذیرد (مثلاً `digitalReceipt`، `idempotencyKey`). راه: پیش‌بررسی (موجود) + مرحله صریح `check-indexes.js` در Deploy؛ در صورت تأیید `autoIndex:false`. ساخت ۸۲ Index روی DB تازه ≈ ۵۴۴ ms.
- **وابستگی CI:** `mongo-compose` در ۳.۳ تا ۳.۸ دقیقه تمام می‌شود، هم‌زمان با `quality`؛ `needs` فقط ۶ تا ۲۴ ثانیه به انتشار `image` اضافه می‌کند.

### تصحیح گزارش قبل
- `live-restore` روشن است: Restart خود Docker کانتینرها را نمی‌خواباند. فقط Reboot کامل VPS اختلال دارد.
- CI برای Commit مستندات فاز ۶ (`bd9ed23`) موفق شد.

### NOT VERIFIED
- هر چه فقط روی VPS قابل اثبات است (RAM و `mongod` میزبان، Docker، دیسک، Firewall، Mirror آروان، Preflight واقعی).
- متن قالب sms.ir؛ ظاهر UI در مرورگر.

### فاز ۶.۱.۱ — سخت‌سازی Preflight (Dec 2026)
- فقط کد/سند؛ روی VPS چیزی اجرا نشده. `scripts/vps/preflight.sh` بازنویسی شد: فهرست مجاز به‌جای Mask کردن Regex.
- پروسه‌ها: فقط PID/کاربر/نام اجرایی/RSS/CPU. `mongod` میزبان: فقط Flagهای مجاز با الگوی بی‌خطر. `daemon.json`: فقط فیلدهای تأییدشده؛ بقیه فقط نام. فیلتر خروجی (URI، token/password، Bearer) به‌عنوان لایه دوم.
- گزارش: پیش‌فرض `/root/vps-preflight/` (`0700`/`0600`)، خارج از Git؛ مسیر صریح فقط در پوشه خصوصی، بدون بازنویسی و Symlink.
- پیش‌فرض **خاموش**: `--compose-check`، `--blob-test`. پورت ۲۲ هرگز تست نمی‌شود مگر صریح. `du` فقط `/opt/storefront/repo`.
- تست‌ها با اعتبارنامه ساختگی: `test-preflight-hardening.sh` (۳۴ مورد، شامل Listener واقعی روی ۲۲)، `test-preflight-mirror.sh` (۱۲ مورد)؛ هر دو در CI.
- NOT VERIFIED: اجرا روی VPS واقعی.


## فاز ۹ — Nginx، SSL، Monitoring (Dec 2026، Branch `docker-migration`)
- **وضعیت:** کد، تست و Runbook آماده‌اند (`docs/PHASE9-EDGE-RUNBOOK.md`). روی VPS هیچ چیزی اجرا نشده؛ پورت ۸۰/۴۴۳ باز نشده؛ DNS و Certificate واقعی دست نخورده.
- **معماری:** `nginx` (`nginxinc/nginx-unprivileged:1.28-alpine`) و `certbot` در Profile `edge` فایل `docker-compose.prod.yml`. `deploy.sh`/`update.sh` فقط `up -d app` اجرا می‌کنند؛ پس nginx را شروع نمی‌کنند. Nginx روی شبکه `default` است، **نه** `storefront_db`. بدون Host Network و بدون Docker Socket. Upstream: `app:3000` با `resolver 127.0.0.11` (تغییر IP کانتینر بعد از Deploy مشکل نمی‌سازد). `127.0.0.1:3000` برای `update.sh`، Cron و Warm-up حفظ شد.
- **هشدار:** پورت‌های منتشرشده توسط Docker از UFW عبور می‌کنند. شروع `nginx` یعنی باز شدن ۸۰/۴۴۳.
- **دو حالت Config:** `bootstrap` (فقط HTTP، ACME، `/healthz`، بقیه ۵۰۳، بدون ارجاع به Certificate) و `production` (HTTPS/HTTP2، TLS 1.2/1.3، Redirect، Rate Limit، Cache فقط `/_next/static/`). قالب‌ها در `deploy/nginx/templates`، رندر با `scripts/vps/nginx-render.sh`، تعویض امن با `scripts/vps/edge.sh mode` (تست داخل کانتینر + بازگشت خودکار).
- **Rate Limit (هر IP):** OTP `/api/v1/auth/otp/request` و `/api/v1/account/phone/request-otp` = 20/min با burst 20؛ سایر `/api/v1/auth/` = 60/min؛ Upload = 30/min؛ عمومی = 30/s با burst 90. مقدارها بخاطر CGNAT موبایل سخاوتمندانه‌اند. محدودیت IP داخل برنامه (D3) هنوز نیست.
- **Upload:** `/api/v1/uploads` سقف `10304k` = دقیقاً `MAX_REQUEST_BYTES` برنامه (10 MiB + 64 KiB). بقیه مسیرها 2 MiB. Import استان 5300k.
- **IP کلاینت:** nginx `X-Forwarded-For` را بازنویسی می‌کند (نه Append) چون برنامه اولین مقدار را می‌خواند.
- **مسیرهای بسته در Edge:** `/api/v1/cron/*` و `/api/internal/*` → ۴۰۴ (Cron/Warm-up داخل کانتینر اجرا می‌شوند).
- **Media:** `media.saghatchi.ir` روی ParsPack است؛ `/media` در nginx محلی **عمداً نیست**. Cache تصاویر روی VPS نیاز به تصمیم معماری دارد (گزارش شد).
- **SSL:** Certbot یک‌بار‌مصرف (uid 101، Webroot، بدون Docker Socket). کلید خصوصی در `/opt/storefront/letsencrypt` (خارج از Git). تمدید: `storefront-cert-renew.timer` → `cert-renew.sh` (Reload فقط اگر Certificate عوض شد). HSTS فقط با `HSTS_MAX_AGE>0` در `edge.env`، بعد از اثبات HTTPS. OCSP Stapling نیست (Let's Encrypt OCSP را متوقف کرده).
- **دامنه تست:** پیشنهاد پیش‌فرض: رکورد جدید `staging.saghatchi.ir` → IP سرور؛ Apex و www تا فاز ۱۴ دست نخورند. `CERTBOT_EMAIL` را کاربر باید بدهد.
- **Monitoring:** `scripts/vps/monitor.sh` (Timer هر دقیقه): کانتینرها، `/api/health`، `/api/ready`، HTTPS، انقضای Certificate (<14 روز)، دیسک ≥85٪، RAM <600 MiB، بار CPU. هشدار بعد از ۲ شکست پشت‌سرهم، تکرار هر ۶ ساعت، پیام بازیابی. Hook همان `alert-hook.sh` فاز ۸ (`deploy/alert-hook.example.sh`؛ پیش‌فرض فقط Journal؛ SMS با `ALERT_SMS_ENABLE=1`). محدودیت: Monitor روی خود VPS است؛ Uptime بیرونی لازم است.
- **تست‌ها:** `scripts/ci/nginx-config-test.sh` (۴۴ مورد با Nginx واقعی)، `monitor-test.sh` (۲۰ مورد)، `edge-compose-test.sh` (Docker واقعی؛ Job `edge` در CI، پیش‌نیاز انتشار Image).
- **NOT VERIFIED:** Pull و رفتار ایمیج nginx/certbot روی VPS و Mirror آروان، Digest Pin (باید از `RepoDigests` خوانده شود)، صدور/تمدید واقعی Certificate، SMS/Alert واقعی، مصرف منابع Monitor روی VPS، `NEXT_PUBLIC_APP_URL` نهایی (Build-time).
- **اصلاح ۹.۱ (بعد از بازبینی):** `edge.sh up`، `cert-issue.sh` و `cert-renew.sh` مقدار `IMAGE_TAG` را از `/opt/storefront/state/current` می‌خوانند (Compose آن را برای هر دستور لازم دارد؛ نبودن/خالی/نامعتبر بودن فایل = خطای روشن بدون اجرای Docker). `edge.env` هیچ‌جا `source` نمی‌شود (`scripts/vps/edge-lib.sh` با grep می‌خواند و کاراکترهای غیرمجاز را رد می‌کند). پیش‌فرض‌ها: `DOMAIN=staging.saghatchi.ir`، `EXTRA_NAMES` خالی، `CERTBOT_EMAIL=Persboy.dev@gmail.com`، `HSTS_MAX_AGE=0`، Alert فقط Journal. `preflight` فقط‌خواندنی است، DNS دامنه تست را (انتظار 185.165.28.58) و ufw را با مدیریت دسترسی نشان می‌دهد. `monitor.sh` هم اکنون `edge.env` را با `edge-lib.sh` می‌خواند (نه source)؛ فایل ناامن = Check ناموفق `edge-env`.

### F1 (فاز ۹) — اجرای `read_only` برای app: Staging مستقل (Dec 2026، `docker-migration`)

- **وضعیت:** آماده‌سازی کد و Workflow انجام شد. **Runtime Test روی VPS هنوز اجرا نشده (NOT VERIFIED).** F2 و F3 شروع نشده‌اند.
- **تصمیم مالک (۲۰۲۶-۱۲-۱۰):** روش B. Staging روی پورت داخلی `127.0.0.1:3100` (دسترسی با SSH Tunnel). تغییری در Nginx، DNS و Production مجاز نیست. Image مستقل در GitHub Actions با Build Arg. `isrFlushToDisk: false` فقط برای Image Staging.
- **شواهد Runtime از کانتینر Production (به‌دست مالک):** `docker diff` نوشتن ISR را در `/app/.next/server/route-cache` (~740 KB) نشان داد. `/app/.next/server/app` حدود ۲۰ MB Build Artifact است و **نباید با Volume یا tmpfs پوشانده شود**. تنظیمات واقعی: `isrFlushToDisk=true`، بدون Custom Cache Handler، `maximumDiskCacheSize` تعریف‌نشده.
- **تغییر کد:** `next.config.ts` فقط با `ISR_FLUSH_TO_DISK=0` در زمان Build کلید `experimental.isrFlushToDisk=false` را اضافه می‌کند. `Dockerfile` یک `ARG ISR_FLUSH_TO_DISK` **بدون مقدار پیش‌فرض** دارد. بدون Build Arg هیچ کلیدی اضافه نمی‌شود و Image Production بدون تغییر می‌ماند. **شاهد (Build واقعی، Node 22 محلی):** دو `next build` (بدون Arg و با Arg) در `required-server-files.json` فقط در `experimental.isrFlushToDisk` تفاوت داشتند (`true` در برابر `false`).
- **Image:** `.github/workflows/staging-image.yml` (فقط با تغییر فایل‌های Staging) ساخته می‌شود: `ghcr.io/<repo>:staging-isr0-<full sha>`. Cache مستقل (`scope=staging`). Tag هرگز `<sha>` یا `latest` نیست و `deploy.sh`/`update.sh` از آن استفاده نمی‌کنند. گیت‌ها: Assert `isrFlushToDisk=false`، Trivy، `runtime-smoke.sh`، `readonly-smoke.sh` (اجرای `--read-only`، سلامت، بدون نوشتن زیر `/app`، بدون EROFS). تنها بعد از همه این‌ها Push می‌شود. (این Workflow جدا از `ci.yml` است و Gateهای `ci.yml` را تکرار نمی‌کند.)
- **Staging مستقل (`docker-compose.staging.yml`، پروژه `storefront-staging`):** کانتینرهای `staging-app` و `staging-mongo`؛ شبکه‌های `staging_default` و `staging_db` (internal)؛ Volumeهای `staging_mongo_data` و `staging_mongo_config`؛ پورت `127.0.0.1:3100`؛ Mongo تک‌نود Replica Set با Auth و Keyfile، بدون انتشار پورت؛ `app` با `read_only: true`، `tmpfs /tmp` (uid 1001)، `cap_drop ALL`. سقف‌های `mem_limit 1g`، `cpus 1.5`، `pids_limit 512` فقط برای محافظت از Production روی همان VPS هستند و **مقدار F2 نیستند**.
- **`scripts/staging/staging-setup.sh`:** پوشه `/opt/storefront-staging` (جدا از `/opt/storefront`). Secretهای Mongo، AUTH، OTP، CRON و WARMUP تصادفی و جدید. فقط یک فهرست سفید از کلیدهای سرویس خارجی (SMS.ir، ورود FTP ParsPack، Neshan، شناسه پذیرنده Zarinpal) از فایل Production **خوانده** می‌شود. `MONGODB_URI` و Secretهای Production کپی نمی‌شوند. `ZARINPAL_MODE=sandbox`. FTP روی `/domains/pz26070.parspack.net/public_html/staging` و آدرس عمومی `https://media.saghatchi.ir/staging`. اسکریپت قبل از پایان Assert می‌کند که URI و `AUTH_SECRET` با Production یکی نباشد. تست محلی با فایل ساختگی (بدون Secret واقعی) انجام شد، شامل حالت‌های منفی.
- **Cron:** برای Staging هیچ Timer نصب نمی‌شود. هر Cron یا Warm-up فقط دستی و روی داده آزمایشی.
- **تست‌ها (محلی، Node 22، نه 24):** ESLint، Typecheck، Vitest (۱۱۵۴ موفق، ۳ Skip شناخته‌شده، شامل ۴ تست جدید `isr-flush-config.test.ts`)، `next build` (دو بار).
- **NOT VERIFIED (باید روی VPS اجرا شوند):** اجرای واقعی `read_only`، ISR با `isrFlushToDisk=false`، رفتار Image Optimizer بدون کش دیسکی، `/tmp` (sharp/libvips)، Upload و FTP Staging، OTP واقعی، سفارش و پرداخت Sandbox، Restart، قطع MongoDB و `ISR_STRICT`.
- **TODO:** Runtime Test گام‌به‌گام با مالک (`docs/STAGING-F1-RUNBOOK.md`)؛ گزارش در `Phase-9/F1-Runtime-Test-Report.md` (مخزن `Carpet-reports`).

### F3 (فاز ۹) — Volume پایدار برای Cache تصاویر بهینه‌شده Next.js (Dec 2026، `docker-migration`)

- **وضعیت:** F3 **PASS (تست ایزوله Staging)**. `image-cache-volume-test.sh` روی VPS با Image `d6537f9…` اجرا شد: PASS=16 FAIL=0 (Recreate → HIT، مالکیت 1001:1001، کنترل بدون Volume → MISS). Production دست نخورده (Deploy/Restart/Volume ساخته نشد). Compose واقعی (`up -d app` با `app-cache-init`) و Rollback واقعی روی Production هنوز NOT VERIFIED؛ در اولین Deploy مالک بررسی شود. Phase 10 شروع نشده.
- **تصمیم مالک:** `media.saghatchi.ir` روی ParsPack می‌ماند؛ Optimizer در `app`؛ Cache بهینه‌شده روی VPS پایدار.
- **شواهد کد (Next 16.4.6، خوانده‌شده در `node_modules`):** مسیر Cache = `<distDir>/cache/images` = `/app/.next/cache/images`. Cache دیسکی **فقط وقتی فعال است** که `experimental.isrFlushToDisk=true` و `images.maximumDiskCacheSize!==0` و Custom Cache Handler نباشد. کلید Cache شامل Build ID نیست؛ پس بعد از Deploy معتبر می‌ماند. پیش‌فرض `maximumDiskCacheSize` = ۵۰٪ فضای آزاد دیسک در زمان Start (LRU).
- **طراحی (فقط `docker-compose.prod.yml`، Dockerfile بدون تغییر):** Volume نام‌دار `storefront_next_image_cache` فقط روی `/app/.next/cache/images` (نه `.next` و نه `.next/cache`). علت سرویس Init: Image این پوشه را ندارد و Volume جدید `root:root` ساخته می‌شود؛ کپی مالکیت از Image رخ نمی‌دهد. سرویس `app-cache-init` (همان Image/Tag، `user 0:0`، فقط `CAP_CHOWN`، `network_mode none`، `read_only`) دستور `chown 1001:1001 /cache` را اجرا می‌کند (غیربازگشتی، Idempotent). `app` با `depends_on: service_completed_successfully` منتظر آن است؛ پس `deploy.sh`/`update.sh` (`up -d app`) و Rollback خودکار آن را اجرا می‌کنند. اسکریپت‌های Deploy هیچ Volume پاک نمی‌کنند (تست استاتیک).
- **ریسک/تصمیم لازم:** (۱) `maximumDiskCacheSize` را صریح تنظیم کن (پیشنهاد: ۱ GB)؛ پیش‌فرض تا ~۳۷ GB از ۸۹ GB دیسک. تغییر `next.config.ts` بدون تأیید انجام نشد. (۲) **تعارض با F1 روش B:** `isrFlushToDisk=false` کل Cache دیسکی تصاویر را غیرفعال می‌کند؛ F1-B و F3 با هم بی‌اثرند مگر Custom Cache Handler.
- **تست‌ها:** `scripts/ci/image-cache-static-test.sh` (۹ بررسی، محلی PASS)؛ `scripts/ci/image-cache-volume-test.sh` (۱۵ بررسی با Image واقعی: Volume خام root، Init، مالکیت، MISS→HIT، Recreate→HIT بدون بازنویسی، کنترل بدون Volume، فقط یک Mount) در Job `image` از `ci.yml`. Lint/Typecheck/Test (۱۱۶۵ موفق، ۳ Skip)/Build محلی سبز (Node 22).
- **NOT VERIFIED:** `docker compose up -d app` واقعی (ترتیب Init→app)، Rollback واقعی با Volume موجود و دو Tag، Optimizer با تصاویر واقعی ParsPack.

### Phase 9.7 — Image Staging با `isrFlushToDisk=true` صریح (Dec 2026، `docker-migration`)

- **هدف:** فقط ساخت و انتشار Image مخصوص Staging برای تست معماری A (`read_only` + `isrFlushToDisk=true` + `tmpfs` روی `/app/.next/server/route-cache` + Volume کش تصاویر F3). تست روی VPS جداگانه و توسط مالک انجام می‌شود.
- **تغییر کد:** `next.config.ts` با `ISR_FLUSH_TO_DISK=1` در زمان Build کلید `experimental.isrFlushToDisk=true` را صریح می‌نویسد. بدون متغیر یا با مقدار دیگر هیچ کلیدی اضافه نمی‌شود. `ISR_FLUSH_TO_DISK=0` (Image `staging-isr0-*`) بدون تغییر ماند. `Dockerfile` و Compose Production دست نخوردند.
- **Image:** Workflow جدا `.github/workflows/staging-image-isr1.yml` → `ghcr.io/<repo>:staging-isr1-<full sha>` (Cache مستقل، Tag موجود را بازنویسی نمی‌کند، `deploy.sh`/`update.sh` از آن استفاده نمی‌کنند). گیت‌ها: Assert `isrFlushToDisk=true`، Trivy، `runtime-smoke.sh`، `scripts/ci/readonly-smoke-isr1.sh`.
- **NOT VERIFIED:** رفتار Runtime (ISR روی `tmpfs`، Image Optimizer، `/tmp`، Restart) روی VPS.

## Phase 9.5 — Reconciliation مستندات و زیرساخت (Dec 2026، `docker-migration`)

- **ماهیت:** فقط مستندات + یک اسکریپت فقط‌خواندنی (`scripts/vps/reconcile-readonly.sh`). هیچ تغییری روی VPS یا Production انجام نشد.
- **تصمیم رمزنگاری:** GPG. `age` منسوخ. Fingerprint عمومی (تاریخی؛ از Phase 10.1.5 جایگزین شد، فقط برای Backup قدیمی Staging): `43F38F65C7022C9AA187DCFCCFF200A452586EB0`. کلید خصوصی فقط خارج از VPS.
- **فاز ۱۰ تا الان:** فقط Local Backup (`scripts/backup/*`، Commit `62b1991` یا جدیدتر). `status.json` = `PENDING`؛ `LOCAL_COMPLETE` فقط در stdout. نه Upload، نه Timer، نه Retention، نه Restore، نه Backup تصاویر/تنظیمات.
- **اسناد جدید:** `docs/VPS-GITHUB-RECONCILIATION.md`، `docs/INFRASTRUCTURE-OPEN-ITEMS.md`، `docs/PHASE9-INFRASTRUCTURE-STATUS.md`، `docs/PHASE10-BACKUP-ARCHITECTURE.md`، `PHASE10-ENCRYPTION-GPG.md`، `PHASE10-RESTORE-RUNBOOK.md`، `PHASE10-IMAGES-BACKUP.md`، `PHASE10-RETENTION-AND-ALERTING.md`.
- **Blocker:** (۱) خروجی `reconcile-readonly.sh` از VPS؛ (۲) سه سند در هیچ Repo نیست: `CARPET-RISK-REGISTER.md`، `COLLABORATION-RULES.md`، `Phase-10-Backup-Execution-Design-GPG.md`؛ (۳) تأیید برای Restore آزمایشی.
- **NOT VERIFIED:** وضعیت واقعی VPS، Fingerprint/انقضا/نبود کلید خصوصی روی VPS، `MONGO-VPS-RUNBOOK.md` در برابر Compose فعلی، Risk Register.
- **TODO:** Recipient با Fingerprint کامل اجباری شود؛ `monitor.sh` وضعیت Backup را بسنجد.

## Phase 10.1.2 — سخت‌سازی Local Backup (Dec 2026، `docker-migration`)

- **فقط Repository** (کد + تست مصنوعی). هیچ اجرای VPS/Production/Staging، `mongodump` واقعی، Upload، Cron/Timer، Restore.
- **رفع‌شده:** `status.json` اکنون وضعیت واقعی را ثبت می‌کند (Schema 2: `status` کلی `PENDING`/`FAILED`، `local.status`، `result=LOCAL_COMPLETE`، مقصدها `PENDING`). Recipient فقط با Fingerprint کامل و پین‌شده (پیش‌فرض `43F38F65…6EB0`)، کلید باید معتبر باشد، کلید خصوصی روی میزبان ممنوع، بررسی بسته‌های رمزنگاری. فایل Secret دیگر `source` نمی‌شود. گارد محیط/کانتینر. مدیریت SIGINT/SIGTERM و بازیابی Work Dir مانده. پوشه `failed/` فقط Work Dir همان اجرا را جابه‌جا می‌کند.
- **عمداً مانده:** `--trust-model always` (هویت با Fingerprint کامل پین شده است).
- **هنوز ساخته نشده:** `backup-config.sh`، `backup-images.mjs`، `upload-backups.sh`، `retry-queue.sh`، `verify-backup.sh`، `restore.sh`، `retention.sh`، Timer/هشدار، Restore آزمایشی.
- **NOT VERIFIED:** اجرا روی VPS با Docker/Mongo/GPG واقعی (مثلاً رفتار `docker exec` با Mongo واقعی، نسخه gpg روی Ubuntu 22.04).
- سند: `docs/PHASE10-BACKUP-LOCAL.md`.

## Phase 10.1.3 — Security Hardening & SIGKILL Recovery (Dec 2026، `docker-migration`)

- **فقط Repository.** بدون اجرای VPS/Production/Staging.
- **Fingerprint (تاریخی؛ در 10.1.5 به `BACKUP_GPG_FINGERPRINT` منتقل شد):** ثابت داخل اسکریپت؛ هیچ Override (حذف `GPG_EXPECTED_FINGERPRINT`، `*_BIN`، `LOCK_DIR`). تست با **کپی موقت یک‌خطی‌تغییریافته** (نه Env).
- **کلید خصوصی:** هر کلید خصوصی در Keyring همین اجرا یا عدم‌اثبات نبودن آن ⇒ توقف؛ `BACKUP_ALLOW_LOCAL_SECRET_KEY` حذف شد.
- **چرخه Process:** Lock `flock` به ارث رسیده به فرزندان؛ Process Group؛ تأیید مرگ همه اعضا قبل از دست‌زدن به فایل؛ بازیابی Work Dir فقط با Lock + اسکن `/proc`؛ در شک Exit 3 و حفظ Dir.
- **NOT VERIFIED:** اجرا روی VPS؛ حالت Inconclusive واقعی. سند: `docs/PHASE10-BACKUP-LOCAL.md`.

## Phase 10.1.4 — Fail-Closed Process Verification (Dec 2026، `docker-migration`)

- **فقط Repository.** `lib/process-safety.sh` (وضعیت گروه: ALIVE/DEAD/UNKNOWN؛ فقط DEAD اجازه پاک‌سازی)، `lib/scan-workdir.py` (UNUSED/IN_USE/INCONCLUSIVE؛ بدون قاعده سنی؛ مرز دسترسی: کاربر سرویس غیر-Root، Base Dir ‎0700).
- **Exit Codes:** 3 = بازیابی رد شد؛ 4 = وضعیت Process تأیید نشد (هیچ‌چیز پاک/جابه‌جا نشد).
- **سازگاری:** اجرای Root رد می‌شود. **NOT VERIFIED:** VPS. سند: `docs/PHASE10-BACKUP-LOCAL.md`.

## Phase 10.1.5 — انتقال Trust Anchor GPG به `BACKUP_GPG_FINGERPRINT` (Dec 2026، `docker-migration`)

- **فقط Repository** (کد + تست + مستندات). هیچ تغییری روی VPS، Staging یا Production. هیچ Backup/Restore واقعی. هیچ کلید خصوصی در Repository یا VPS. کلید عمومی جدید روی VPS نصب **نشد**.
- **تغییر کد:** `backup-mongo.sh` (نسخه 10.1.5) Fingerprint را فقط از متغیر محیطی `BACKUP_GPG_FINGERPRINT` می‌خواند. ثابت `APPROVED_GPG_FINGERPRINT` و متغیر `GPG_RECIPIENT` حذف شدند (`GPG_RECIPIENT` اگر تعریف باشد، شکست). فقط ۴۰ Hex کامل (حروف کوچک → بزرگ)؛ Fingerprint زیرکلید رد می‌شود؛ آرگومان CLI رد می‌شود؛ بدون Fallback؛ همه بررسی‌ها قبل از هر `docker`/DB. کلید Disabled هم رد می‌شود (قبلاً فقط Expired/Revoked/Invalid رد می‌شد).
- **Trust Anchor جدید (در مستندات):** `8132B5D30CB1C4703B347E74EC64C9C8AE2A65EA`. **کلید قدیمی** `43F38F65C7022C9AA187DCFCCFF200A452586EB0` فقط مربوط به Backup قبلی Staging است؛ آن Backup فقط با Private Key قدیمی باز می‌شود. دو Trust Anchor جدا هستند.
- **الزام عملیاتی:** `BACKUP_GPG_FINGERPRINT` Secret نیست ولی کنترل امنیتی است. فقط در EnvironmentFile مورداعتماد (مالک root، غیرقابل‌نوشتن برای کاربر Backup). تغییر کلید = تغییر Environment + Import کلید عمومی، نه تغییر کد.
- **تست:** `test-backup-mongo.sh` اسکریپت واقعی و دست‌نخورده را اجرا می‌کند (`mkcopy` ثابت‌دستکاری‌شده حذف شد). Keyringهای موقت و ایزوله؛ Fixtureهای GnuPG واقعی (Expired، Revoked، Disabled، بدون کلید رمزنگاری، زیرکلید Expired، کلید با زیرکلید رمزنگاری). تنها کپی‌های باقی‌مانده بایت‌به‌بایت یکسان‌اند (`cmp`) و فقط برای جایگزینی Helper Library در تست‌های Fault-Injection.
- **NOT VERIFIED:** نصب کلید جدید و تعریف Env روی VPS؛ اجرا با Docker/Mongo واقعی؛ Restore با کلید جدید.
- **اقدام بعدی برای VPS (اجرا نشده، نیازمند تأیید):** تأیید مستقل Fingerprint؛ Import کلید **عمومی**؛ ساخت EnvironmentFile؛ اجرای آزمایشی Staging؛ Restore آزمایشی. اسناد: `docs/PHASE10-ENCRYPTION-GPG.md`، `docs/PHASE10-BACKUP-LOCAL.md`.

## Phase 10.2 — خودکارسازی سامانه Backup (Repository فقط؛ VPS دست‌نخورده)

- **وضعیت:** کد، تست Synthetic و مستندات روی `docker-migration`؛ هیچ تغییری روی VPS/Production، هیچ Backup/Upload/Restore/Retention واقعی، هیچ Credential واقعی. وضعیت هر قابلیت در `docs/PHASE10-BACKUP-ARCHITECTURE.md` (جدول «وضعیت پیاده‌سازی 10.2»).
- **Entry Point:** `scripts/backup/backupctl.sh` (`preflight backup upload retry verify images config retention restore status run watch stats setup schema`). `backup-mongo.sh` 10.1.5 و Helperها **بدون تغییر** و به‌صورت زیرفرایند اجرا می‌شوند؛ `test-backup-mongo.sh` (39 گروه) همچنان پاس می‌شود. بسته Python عمداً بیرون از `lib/` است (تست قدیمی `chmod 644 lib/*` می‌کند).
- **تنظیمات:** تنها منبع حقیقت `scripts/backup/config-schema.tsv`؛ نمونه‌ها و `docs/PHASE10-BACKUP-ENV-REFERENCE.md` از آن تولید و با تست مقایسه می‌شوند. فایل‌ها Parse می‌شوند، نه Execute؛ Secret در EnvironmentFile رد می‌شود؛ اولویت مبهم خطاست. `BACKUP_SECRETS_FILE` سازگار ماند؛ جایگزین: Credential سیستمی `backup-secrets`.
- **وضعیت Backup:** پوشه محلی (Immutable، پوشش SHA256SUMS) هرگز تغییر نمی‌کند؛ وضعیت واقعی در `state/<env>/<id>.json` و صف در `queue/<env>/`. `SUCCESS` فقط با Verify مستقل همه اجزا در هر دو مقصد. Retry فقط مقصد ناموفق؛ مقصد موفق دوباره Upload نمی‌شود (`--immutable` + بررسی وجود).
- **تصمیم‌ها:** Unitهای جدید `storefront-backupctl-*` (۸ فایل) برای جلوگیری از تداخل با `storefront-backup-staging.service` موجود؛ هیچ‌کدام نصب/فعال نشده. `rclone sync/purge` در کد وجود ندارد. Retention پیش‌فرض خاموش؛ `--apply` نیازمند Enable + اثبات Restore (PASS کامل با Baseline) + `--apply`. Retention تصاویر فقط Dry-run (NOT IMPLEMENTED برای حذف).
- **یافته حین تست:** بررسی «نبود کلید خصوصی» فقط با `gpg --list-secret-keys --no-autostart` کافی نبود (Agent خاموش = لیست خالی)؛ بررسی فایل‌های Keyring (مثل `backup-mongo.sh`) به `configarchive.check_keyring_has_no_private_keys` اضافه شد و تست دارد.
- **NOT VERIFIED / TODO:** اجرای واقعی با S3 ParsPack و Google Drive واقعی؛ سقف ۳۰۰ درخواست/دقیقه در عمل؛ `mongosh` واقعی برای Manifest تصاویر و آمار Restore؛ `LoadCredential` و دسترسی کاربر سرویس به فایل‌های Allowlist؛ Restore واقعی؛ تشخیص فایل‌های یتیم ParsPack؛ Retention حذف‌کننده تصاویر؛ SMS. اسناد: `docs/PHASE10-*.md`، نصب: `docs/PHASE10-BACKUP-RUNBOOK-INSTALL.md`. تست: `bash scripts/backup/test/run-tests.sh` (نیازمند `rclone`).

- **Phase 10.3 (تصمیم مالک):** `storefront-backup` عضو گروه `docker` نمی‌شود و sudo ندارد. دسترسی به Docker از Broker ریشه‌ای ثابت‌کار (`scripts/backup/broker/docker-broker.py`، Socket Activation، Allowlist دقیق Argv، اعتبارسنجی stdin با قالب ثابت) + Shim (`scripts/backup/shim/docker`) در حالت `BACKUP_DOCKER_MODE=broker`؛ `restore`/`stats` مستقیم. طراحی/ریسک‌ها: `docs/PHASE10-DOCKER-ACCESS-BROKER.md`. نصب نشده؛ نیازمند بازبینی امنیتی مستقل.
- **Build (روشن‌شده):** شکست Build محلی ناشی از نبود Environment ساختگی CI بود (در Workspace تمیز `docker-migration` بدون Phase 10.2 هم همان خطا)؛ با Environment بلوک `quality` در `ci.yml` هم Workspace تمیز و هم Phase 10.2 روی Node 22 و 24 Build می‌شوند.
- **Image Retention:** فقط Dry-run؛ حذف واقعی در فاز جداگانه و فقط با تأیید مستقل مالک.

- **Phase 10.3.1:** Broker سخت‌شد: مقصد Mongo از Unit ریشه‌ای (`BROKER_MONGO_HOSTS/RS`) با Parser واقعی URI؛ Deadline مطلق Header/درخواست/ارسال؛ Environment ثابت Docker؛ تست‌های 10.2/10.3/10.3.1 در Job `backup-local` در CI. گزارش: `docs/PHASE10.3.1-BROKER-SECURITY-REVIEW.md`. **Broker برای نصب آماده نیست** (نیازمند Docker/systemd واقعی، Fuzz، بازبینی مستقل، تأیید مالک). Userinfo: فقط مبهم رد می‌شود (Credential استاندارد در URI لازم است).

- **Phase 10.3.2:** اعتبارسنجی Runtime واقعی Broker روی Runner یک‌بارمصرف GitHub (Workflow `broker-validation.yml`، Harness `scripts/backup/validation/validate.py`؛ Sandbox توسعه Docker/systemd ندارد). نتیجه Run سبز: 52 PASS، 20 VERIFIED، 1 NOT VERIFIED، 0 FAIL. یافته‌های رفع‌شده: `BACKUP_SECRETS_FILE` در env، Credential سیستمی root+ACL (کپی خصوصی در RuntimeDirectory)، `status` بدون Credential، `stats` روی منبع Auth‌دار، Shim با خطای اتصال. مستند: رفتار `Requires=docker.service`، افت ≈12s پس از Burst. **Broker هنوز مجوز نصب ندارد**؛ باز: Ubuntu 22.04/systemd 249، Fuzz طولانی، بازبینی مستقل، uid جدا برای هر Environment.

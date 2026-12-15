# موارد باز زیرساخت

آخرین بررسی: 2026-12-14 — Commit مرجع: `62b1991`. وضعیت‌ها: OPEN، MITIGATED، ACCEPTED، RESOLVED، NOT VERIFIED.

## Blockerها برای ادامه (Phase 10 Part 2)
| # | مورد | نیاز |
|---|---|---|
| B1 | اجرای `reconcile-readonly.sh` روی VPS و ارائه خروجی | مالک |
| B2 | اسناد `CARPET-RISK-REGISTER.md`، `COLLABORATION-RULES.md`، `Phase-10-Backup-Execution-Design-GPG.md` در هیچ دو Repo نیست | مالک باید فایل‌ها را بدهد |
| B3 | Restore آزمایشی و بازیابی کلید GPG | تأیید مالک |

## Risk Register (از Repo قابل‌خواندن نیست؛ وضعیت‌ها پیشنهادی و فقط از شواهد کد)
| ID | موضوع | وضعیت پیشنهادی | شاهد |
|---|---|---|---|
| R-01 | FTP ساده/FTPS | NOT VERIFIED (**حل‌شده نیست**) | ParsPack فقط FTP؛ AUTH SSL 234 دیده شد ولی `FTP_SECURE=none` |
| R-03، R-04 | محدودیت و هزینه Cloud | OPEN | Upload انجام نشده |
| R-06 | Backup مستقل تصاویر | OPEN | هیچ کدی نیست |
| R-07 | دیسک مستقل | OPEN | یک دیسک |
| R-08 | چرخه کامل Backup+Restore | OPEN | Restore اجرا نشده |
| R-09 | گم‌شدن کلید | OPEN | بازیابی کلید اثبات نشده |
| R-10 | Drive وابسته به اینترنت بین‌الملل | OPEN | هیچ جایگزین داخلی نیست |
| R-11 | دیسک فایل موقت | MITIGATED (جزئی) | stream مستقیم به GPG؛ `.partial` + Trap + بررسی فضا؛ روی VPS NOT VERIFIED |
| R-12 | محافظت Secret | MITIGATED (جزئی) | رمز فقط stdin و فایل با Permission؛ `gitleaks` در CI؛ VPS NOT VERIFIED |

## TODO فنی
- ~~Recipient با Fingerprint کامل اجباری شود~~ — انجام شد در Repository (Phase 10.1.2)؛ روی VPS NOT VERIFIED.
- ~~`status.json` و stdout یکسان شوند~~ — انجام شد در Repository (Phase 10.1.2)؛ روی VPS NOT VERIFIED.
- Timer Backup، Upload، Retention، Restore، Backup تصاویر و تنظیمات: ساخته نشده‌اند.
- بررسی `MONGO-VPS-RUNBOOK.md` با Compose فعلی.
- Phase 10.1.3 (Repository): Bypassهای Fingerprint و کلید خصوصی حذف شد؛ بازیابی SIGKILL اثبات‌پذیر شد. **NOT VERIFIED روی VPS:** رفتار `/proc`-scan با Docker/gpg واقعی، حالت «Inconclusive» (Processهای ناخوانا) و رفتار روی Ubuntu 22.04.
- ریسک عملیاتی: Exit 3 (بازیابی رد شد) Backup بعدی را تا بررسی دستی متوقف می‌کند؛ هشدار برای آن هنوز نیست (Phase بعد: Alerting).
- Phase 10.1.4 (Repository): `ps` ناموفق دیگر «مرده» تلقی نمی‌شود (سه‌حالته)؛ قاعده سنی حذف شد؛ مدل Lock/Process Group مستند و تست شد. **ریسک سازگاری:** اجرای Root اکنون رد می‌شود؛ Base Dir باید متعلق به کاربر سرویس و ‎0700 باشد. **ریسک عملیاتی:** `gpg-agent` (یا هر Daemon non-dumpable هم‌کاربر) بازیابی را INCONCLUSIVE می‌کند. **NOT VERIFIED:** روی VPS و با Docker/Mongo واقعی.

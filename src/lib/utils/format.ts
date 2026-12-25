const faDigits = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
const arabicIndicDigits = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => faDigits[Number(d)]);
}

/**
 * Converts Persian (۰-۹) and Arabic-Indic (٠-٩) digits to plain ASCII
 * digits. Many phones/OSes type Persian digits directly from a
 * numeric keyboard, so any numeric `<input>` must normalize before
 * stripping non-digit characters — otherwise every digit already
 * shown on screen (rendered in Persian via `toPersianDigits`) looks
 * like a non-digit character and gets wiped on the next keystroke.
 */
export function toEnglishDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (d) => {
    const faIndex = faDigits.indexOf(d);
    if (faIndex !== -1) return String(faIndex);
    return String(arabicIndicDigits.indexOf(d));
  });
}

/** Strips everything except digits, after normalizing Persian/Arabic-Indic digits to ASCII. */
export function digitsOnly(value: string): string {
  return toEnglishDigits(value).replace(/[^0-9]/g, "");
}

const tomanFormatter = new Intl.NumberFormat("fa-IR");

/** Formats an integer amount (in Toman) with Persian digit grouping. */
export function formatToman(amount: number): string {
  return `${tomanFormatter.format(amount)} تومان`;
}

/**
 * فونت IRANYekanX Pro چند گلیف اختصاصی برای نماد «تومان» دارد که با
 * قانون Ligature داخل خود فونت (Feature `rlig` — همیشه در مرورگر
 * فعال است و برخلاف `liga` قابل خاموش‌کردن نیست) فعال می‌شوند: وقتی
 * متن دقیقاً کلمه «تومان» و بلافاصله بعدش یک یا چند نویسه «ء»
 * (Arabic Letter Hamza، U+0621) بیاید، فونت این دنباله را با یک گلیف
 * واحد جایگزین می‌کند. با بررسی مستقیم جدول GSUB فایل فونت سه
 * واریانت پیدا شد: «ء»×۱ (گلیف `tomaan`، تا ۰.۲۵em زیر خط پایه
 * می‌آید)، «ء»×۲ (گلیف `tomaan.001`، تقریباً کامل روی خط پایه
 * می‌نشیند — مناسب هم‌ردیف کردن با عدد قیمت) و «ء»×۳ (`tomaan.002`،
 * باریک‌تر). این نویسه‌ها نباید در جای دیگری از پروژه استفاده شوند،
 * فقط همین‌جا.
 */
const TOMAN_GLYPH_SUFFIX = "\u0621\u0621";

/** فقط خودِ گلیف تومان (بدون عدد) — برای قرار دادن در یک <span> جدا با سایز/راستای مستقل کنار قیمت. */
export const TOMAN_GLYPH = `تومان${TOMAN_GLYPH_SUFFIX}`;

/** مثل `formatToman` ولی به‌جای کلمه «تومان»، گلیف اختصاصی فونت را نمایش می‌دهد. */
export function formatTomanGlyph(amount: number): string {
  return `${tomanFormatter.format(amount)} ${TOMAN_GLYPH}`;
}

export function formatNumber(value: number): string {
  return tomanFormatter.format(value);
}

export function formatPercent(value: number): string {
  return `${toPersianDigits(value)}٪`;
}

/**
 * Formats a person for display as "نام (شماره تلفن)" — always showing
 * both, instead of silently hiding the phone number whenever a name
 * is present.
 */
export function formatPersonWithPhone(
  fullName: string | null | undefined,
  phoneNumber: string,
): string {
  const phone = toPersianDigits(phoneNumber);
  return fullName ? `${fullName} (${phone})` : phone;
}

/**
 * شماره موبایل پوشیده (0912***4321). نویسه‌های Isolate جهت را ثابت نگه
 * می‌دارند؛ بدون آن‌ها در متن فارسی دو تکهٔ شماره جابه‌جا دیده می‌شوند.
 */
export function maskPhoneNumber(phoneNumber: string): string {
  if (phoneNumber.length < 7) return phoneNumber;
  return `\u2066${phoneNumber.slice(0, 4)}***${phoneNumber.slice(-4)}\u2069`;
}

/** نام شهر برای ذخیره: حروف عربی → فارسی، نیم‌فاصله و فاصله‌های اضافه → یک فاصله. */
export function normalizeCityName(name: string): string {
  return name
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\s\u200c\u200e\u200f]+/g, " ")
    .trim();
}

/**
 * کلید مقایسه برای تشخیص نام تکراری: «قائم شهر»، «قائم‌شهر» و «قایمشهر»
 * یک کلید دارند. فقط برای مقایسه است، نه نمایش یا ذخیره.
 */
export function cityNameKey(name: string): string {
  return normalizeCityName(name)
    .replace(/ /g, "")
    .replace(/[آأإ]/g, "ا")
    .replace(/ئ/g, "ی")
    .replace(/ؤ/g, "و")
    .replace(/[ةۀ]/g, "ه");
}

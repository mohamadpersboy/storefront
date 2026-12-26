import { digitsOnly, toPersianDigits } from "./format";

/** همان جداکننده‌ای که `formatToman` نشان می‌دهد. */
const GROUP_SEPARATOR = "٬";
const DECIMAL_SEPARATOR = "٫";

/** بیشتر از این، `Number` دقیق نیست. */
const MAX_DIGITS = 15;

/** «1500000» را «۱٬۵۰۰٬۰۰۰» نشان می‌دهد. مقدار ذخیره‌شده عوض نمی‌شود. */
export function formatMoneyInput(value: string): string {
  const [whole = "", fraction] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR);
  return toPersianDigits(fraction ? `${grouped}${DECIMAL_SEPARATOR}${fraction}` : grouped);
}

export interface MoneyEdit {
  /** مقدار قبل از ویرایش، بدون جداکننده. */
  previous: string;
  /** متن خام فیلد بعد از ویرایش. */
  text: string;
  /** جای مکان‌نما در متن خام. */
  caret: number;
  /** `InputEvent.inputType` مرورگر. */
  inputType?: string;
}

/**
 * نتیجه یک ویرایش: رقم‌ها و جای مکان‌نما در متن قالب‌بندی‌شده.
 *
 * صفرهای اول عمداً می‌مانند: اگر کاربر «۱» را از «۱٬۰۵۰٬۰۰۰» پاک کند تا رقم دیگری
 * بگذارد، حذف صفر مبلغ را بی‌صدا ده برابر کوچک می‌کند.
 */
export function applyMoneyEdit({ previous, text, caret, inputType = "" }: MoneyEdit): {
  digits: string;
  caret: number;
} {
  // مبلغ اعشاری قدیمی: با ویرایش، بخش اعشار کنار می‌رود تا به رقم‌های صحیح نچسبد.
  const source = previous.includes(".") ? text.split(DECIMAL_SEPARATOR)[0]! : text;
  const previousDigits = previous.split(".")[0]!;

  let digits = digitsOnly(source);
  let before = digitsOnly(source.slice(0, caret)).length;

  // فقط جداکننده پاک شده است: رقم کنار آن پاک شود، وگرنه کلید بی‌اثر به نظر می‌رسد.
  if (inputType.startsWith("delete") && digits === previousDigits && !previous.includes(".")) {
    if (inputType === "deleteContentForward") {
      digits = digits.slice(0, before) + digits.slice(before + 1);
    } else if (before > 0) {
      digits = digits.slice(0, before - 1) + digits.slice(before);
      before -= 1;
    }
  }

  if (previousDigits === "0" && digits.length > 1 && digits.startsWith("0")) {
    digits = digits.replace(/^0+(?=\d)/, "");
    before = Math.min(before, digits.length);
  }

  if (digits.length > MAX_DIGITS) {
    digits = previousDigits;
    before = Math.min(before, digits.length);
  }

  return { digits, caret: caretAfterDigits(formatMoneyInput(digits), before) };
}

function caretAfterDigits(formatted: string, count: number): number {
  let seen = 0;
  let index = 0;
  while (seen < count && index < formatted.length) {
    if (formatted[index] !== GROUP_SEPARATOR) seen += 1;
    index += 1;
  }
  return index;
}

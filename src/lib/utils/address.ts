import type { AddressType } from "@/models/Address";
import { toPersianDigits } from "@/lib/utils/format";

/**
 * برچسب فارسی هر نوع آدرس — «خانه»/«محل کار» همیشه از همین‌جا
 * ساخته می‌شوند (نه از Database) تا اگر فردا متن دقیق تغییر کرد،
 * فقط یک‌جا اصلاح شود. برای `"other"` برچسب واقعی همان `customTitle`
 * ذخیره‌شده در Database است.
 */
export const ADDRESS_TYPE_LABELS: Record<AddressType, string> = {
  home: "خانه",
  work: "محل کار",
  other: "سایر",
};

export function getAddressDisplayTitle(address: {
  addressType: AddressType;
  customTitle?: string | null;
}): string {
  if (address.addressType === "other") {
    return address.customTitle?.trim() || ADDRESS_TYPE_LABELS.other;
  }
  return ADDRESS_TYPE_LABELS[address.addressType];
}

/** «خیابان …، پلاک ۱۲، طبقه ۳، واحد ۵» — فقط بخش‌های پرشده؛ تنها منبع این متن در همه صفحه‌ها. */
export function formatAddressLine(address: {
  addressLine: string;
  plaque?: string | null;
  floor?: string | null;
  unit?: string | null;
}): string {
  const parts = [
    ["پلاک", address.plaque],
    ["طبقه", address.floor],
    ["واحد", address.unit],
  ]
    .filter(([, value]) => value?.trim())
    .map(([label, value]) => `${label} ${toPersianDigits(value!.trim())}`);
  return [address.addressLine, ...parts].join("، ");
}

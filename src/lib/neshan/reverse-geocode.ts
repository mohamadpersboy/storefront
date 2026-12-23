import { env } from "@/config/env";
import { cityNameKey, normalizeCityName } from "@/lib/locations/city-name";

/**
 * تبدیل نقطه به آدرس (فقط سرور). کلید «نقشه وب» نشان این سرویس را ندارد؛
 * کلید جدای «سرویس‌ها» لازم است که محدودیت دامنه ندارد، پس هرگز نباید به
 * مرورگر برسد. به همین دلیل درخواست از `/api/v1/locations/reverse` می‌گذرد.
 */
const REVERSE_URL = "https://api.neshan.org/v5/reverse";
const TIMEOUT_MS = 8_000;

export interface NeshanAddress {
  province: string | null;
  city: string | null;
  addressLine: string | null;
}

export type ReverseGeocodeOutcome =
  | { status: "ok"; address: NeshanAddress }
  | { status: "not_configured" | "not_found" | "failed" };

function text(value: unknown): string | null {
  return typeof value === "string" ? normalizeCityName(value) || null : null;
}

export async function reverseGeocode(lat: number, lng: number): Promise<ReverseGeocodeOutcome> {
  const key = env.NESHAN_SERVICE_API_KEY;
  if (!key) return { status: "not_configured" };

  try {
    const res = await fetch(`${REVERSE_URL}?lat=${lat}&lng=${lng}`, {
      headers: { "Api-Key": key },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      // فقط کد: مختصات مشتری و کلید در لاگ نمی‌آیند.
      console.error(`[neshan] reverse failed: HTTP ${res.status}`);
      return { status: "failed" };
    }
    const body = (await res.json()) as Record<string, unknown>;
    const address = {
      province: text(body.state),
      city: text(body.city),
      addressLine: text(body.formatted_address),
    };
    if (!address.province && !address.city && !address.addressLine) return { status: "not_found" };
    return { status: "ok", address };
  } catch (error) {
    console.error(`[neshan] reverse failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { status: "failed" };
  }
}

/**
 * نام نشان را به نام ثبت‌شده در فهرست خودمان وصل می‌کند («استان تهران» →
 * «تهران»). اول نام کامل، بعد نام بدون پیشوند؛ چون «شهر بابک» خودش نام شهر
 * است. بدون تطبیق `null`: Dropdown فقط نام‌های فهرست را می‌پذیرد.
 */
export function matchLocationName<T extends { name: string }>(
  name: string | null,
  prefix: "استان" | "شهر",
  options: T[],
): T | null {
  if (!name) return null;
  const candidates = [name];
  if (name.startsWith(`${prefix} `)) candidates.push(name.slice(prefix.length + 1));
  for (const candidate of candidates) {
    const match = options.find((option) => cityNameKey(option.name) === cityNameKey(candidate));
    if (match) return match;
  }
  return null;
}

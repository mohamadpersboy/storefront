import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { connectToDatabase } from "@/lib/db/connect";
import { takeUploadSlot } from "@/lib/media/upload-limit";
import { matchLocationName, reverseGeocode } from "@/lib/neshan/reverse-geocode";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { City } from "@/models/City";
import { Province } from "@/models/Province";

const LIMIT = 20;
const WINDOW_MS = 60_000;

const querySchema = z.object({
  lat: z.string().min(1).pipe(z.coerce.number<string>().min(-90).max(90)),
  lng: z.string().min(1).pipe(z.coerce.number<string>().min(-180).max(180)),
});

/** تبدیل نقطه نقشه به آدرس. ورود لازم است و سقف دارد، چون سهمیه نشان مصرف می‌شود. */
export async function GET(request: NextRequest) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return apiError("موقعیت انتخاب‌شده معتبر نیست", { status: 422 });

  const slot = takeUploadSlot(`reverse:${guard.user._id}`, LIMIT, WINDOW_MS);
  if (!slot.ok) {
    const response = apiError("تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید", { status: 429 });
    response.headers.set("Retry-After", String(slot.retryAfterSeconds));
    return response;
  }

  const result = await reverseGeocode(parsed.data.lat, parsed.data.lng);
  if (result.status === "not_found") return apiError("برای این نقطه آدرسی پیدا نشد", { status: 404 });
  if (result.status !== "ok") {
    return apiError("دریافت آدرس از روی نقشه ممکن نشد", {
      status: result.status === "not_configured" ? 503 : 502,
    });
  }

  await connectToDatabase();
  const provinces = await Province.find({ isActive: true }).select("name").lean();
  const province = matchLocationName(result.address.province, "استان", provinces);
  const cities = province
    ? await City.find({ province: province._id, isActive: true }).select("name").lean()
    : [];
  const city = matchLocationName(result.address.city, "شهر", cities);

  return apiSuccess({
    province: province?.name ?? null,
    city: city?.name ?? null,
    addressLine: result.address.addressLine,
  });
}

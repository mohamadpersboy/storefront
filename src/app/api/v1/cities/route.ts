import type { NextRequest } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { City } from "@/models/City";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { logActivity } from "@/lib/audit/log-activity";
import { createCity } from "@/lib/locations/manage-cities";
import { createCitySchema } from "@/lib/validations/cities";

/**
 * بدون Auth — عمومی، مشابه /api/v1/provinces. همیشه بر اساس Query
 * Param `province` فیلتر می‌شود تا هرگز کل جدول شهرها یک‌جا برنگردد؛
 * طبق سند Audit، Dropdown شهر فقط باید شهرهای همان استان انتخاب‌شده را
 * نشان دهد.
 */
export async function GET(request: NextRequest) {
  const provinceId = request.nextUrl.searchParams.get("province");

  if (!provinceId || !mongoose.isValidObjectId(provinceId)) {
    return apiError("شناسه استان معتبر نیست", {
      status: 422,
      errors: { province: ["شناسه استان معتبر نیست یا ارسال نشده است"] },
    });
  }

  await connectToDatabase();
  const cities = await City.find({ province: provinceId, isActive: true })
    .sort({ name: 1 })
    .lean();

  return apiSuccess(cities.map((c) => ({ id: String(c._id), name: c.name, code: c.code })));
}

/** افزودن شهر دستی؛ کد (`C-0001`) خودکار ساخته می‌شود. */
export async function POST(request: Request) {
  const guard = await requireApiUser(PERMISSIONS.LOCATIONS_MANAGE);
  if (guard.response) return guard.response;

  const parsed = createCitySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  const result = await createCity(parsed.data);
  if (!result.ok) {
    return apiError(result.message, {
      status: result.status,
      ...(result.field ? { errors: { [result.field]: [result.message] } } : {}),
    });
  }

  const { city, provinceName } = result.data;
  await logActivity({
    actor: guard.user,
    action: "locations.city_created",
    targetType: "City",
    targetId: city.id,
    description: `شهر «${city.name}» به استان «${provinceName}» اضافه شد`,
  });

  return apiSuccess(
    { id: city.id, name: city.name, code: city.code },
    { message: "شهر اضافه شد", status: 201 },
  );
}

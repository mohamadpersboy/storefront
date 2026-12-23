import type { NextRequest } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { listCitiesForManagement } from "@/lib/locations/manage-cities";
import { apiError, apiSuccess } from "@/lib/utils/api-response";

/** برخلاف `GET /cities` (عمومی)، شهرهای غیرفعال را هم برمی‌گرداند. */
export async function GET(request: NextRequest) {
  const guard = await requireApiUser(PERMISSIONS.LOCATIONS_READ);
  if (guard.response) return guard.response;

  const provinceId = request.nextUrl.searchParams.get("province");
  if (!provinceId || !mongoose.isValidObjectId(provinceId)) {
    return apiError("شناسه استان معتبر نیست", { status: 422 });
  }

  await connectToDatabase();
  return apiSuccess(await listCitiesForManagement(provinceId));
}

import { connectToDatabase } from "@/lib/db/connect";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { listProvincesWithCounts } from "@/lib/locations/manage-cities";
import { apiSuccess } from "@/lib/utils/api-response";

/** استان‌ها عمداً فقط خواندنی هستند؛ افزودن/حذف فقط برای شهر است. */
export async function GET() {
  const guard = await requireApiUser(PERMISSIONS.LOCATIONS_READ);
  if (guard.response) return guard.response;

  await connectToDatabase();
  return apiSuccess(await listProvincesWithCounts());
}

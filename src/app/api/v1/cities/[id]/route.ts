import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/connect";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { logActivity } from "@/lib/audit/log-activity";
import { deleteCity, updateCity } from "@/lib/locations/manage-cities";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { updateCitySchema } from "@/lib/validations/cities";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  const guard = await requireApiUser(PERMISSIONS.LOCATIONS_MANAGE);
  if (guard.response) return guard.response;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return apiError("شهر یافت نشد", { status: 404 });

  const parsed = updateCitySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  const result = await updateCity(id, parsed.data);
  if (!result.ok) {
    return apiError(result.message, {
      status: result.status,
      ...(result.field ? { errors: { [result.field]: [result.message] } } : {}),
    });
  }

  const { city, previousName, addressesUpdated } = result.data;
  const parts = [
    city.name !== previousName
      ? `نام «${previousName}» به «${city.name}» تغییر کرد (${addressesUpdated} آدرس به‌روز شد)`
      : null,
    parsed.data.isActive !== undefined
      ? `شهر «${city.name}» ${city.isActive ? "فعال" : "غیرفعال"} شد`
      : null,
  ].filter(Boolean);
  if (parts.length > 0) {
    await logActivity({
      actor: guard.user,
      action: "locations.city_updated",
      targetType: "City",
      targetId: city.id,
      description: parts.join("؛ "),
    });
  }

  return apiSuccess(
    { id: city.id, name: city.name, isActive: city.isActive, addressesUpdated },
    { message: "شهر به‌روز شد" },
  );
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const guard = await requireApiUser(PERMISSIONS.LOCATIONS_MANAGE);
  if (guard.response) return guard.response;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return apiError("شهر یافت نشد", { status: 404 });

  await connectToDatabase();
  const result = await deleteCity(id);
  if (!result.ok) return apiError(result.message, { status: result.status });

  await logActivity({
    actor: guard.user,
    action: "locations.city_deleted",
    targetType: "City",
    targetId: id,
    description: `شهر «${result.data.name}» حذف شد`,
  });

  return apiSuccess({ id }, { message: "شهر حذف شد" });
}

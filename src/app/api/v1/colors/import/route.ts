import { connectToDatabase } from "@/lib/db/connect";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { importColors, type ColorImportSummary } from "@/lib/import/import-colors";
import { parseExcelToNumberedRows, type NumberedRow } from "@/lib/import/parse-excel";
import { validateColorRows } from "@/lib/import/validate-color-rows";
import type { RowError } from "@/lib/import/validate-province-city-rows";
import { toPersianDigits } from "@/lib/utils/format";
import { logActivity } from "@/lib/audit/log-activity";

const rowMessage = (e: RowError) => `سطر ${toPersianDigits(e.row)}: ${e.message}`;

const MAX_FILE_SIZE_BYTES = 1024 * 1024; // فهرست چند هزار رنگ هم از این کوچک‌تر است

export async function POST(request: Request) {
  const guard = await requireApiUser(PERMISSIONS.COLORS_MANAGE);
  if (guard.response) return guard.response;

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");

  if (!(file instanceof File)) {
    return apiError("فایل Excel ارسال نشده است", { status: 422 });
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return apiError("حجم فایل باید کمتر از ۱ مگابایت باشد", { status: 422 });
  }

  let rows: NumberedRow[];
  try {
    rows = await parseExcelToNumberedRows(Buffer.from(await file.arrayBuffer()));
  } catch {
    return apiError("فایل قابل خواندن نیست؛ فایل Excel با فرمت xlsx بفرستید", { status: 422 });
  }
  if (rows.length === 0) {
    return apiError("هیچ رنگی در فایل نیست", { status: 422 });
  }

  const { hasColumns, colors, errors } = validateColorRows(rows);
  if (!hasColumns) {
    return apiError("سطر اول فایل باید دو ستون «نام رنگ» و «کد رنگ» داشته باشد", { status: 422 });
  }
  if (colors.length === 0) {
    return apiError("هیچ سطر معتبری در فایل پیدا نشد", {
      status: 422,
      errors: { rows: errors.map(rowMessage) },
    });
  }

  await connectToDatabase();

  let summary: ColorImportSummary;
  try {
    summary = await importColors(colors);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      return apiError("هم‌زمان رنگی با همین نام ثبت شد؛ فایل را دوباره بارگذاری کنید", {
        status: 409,
      });
    }
    throw error;
  }

  await logActivity({
    actor: guard.user,
    action: "colors.imported",
    targetType: "Color",
    description: `بارگذاری رنگ‌ها از Excel: ${summary.added} رنگ اضافه شد، ${summary.existing.length} رنگ از قبل بود، ${errors.length} سطر رد شد`,
  });

  return apiSuccess(
    {
      ...summary,
      rejectedRows: errors.map(rowMessage),
    },
    { message: "بارگذاری رنگ‌ها انجام شد" },
  );
}

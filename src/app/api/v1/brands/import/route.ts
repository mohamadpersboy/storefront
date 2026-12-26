import { connectToDatabase } from "@/lib/db/connect";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { requireApiUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { importBrands, type BrandImportSummary } from "@/lib/import/import-brands";
import { parseExcelToNumberedRows, type NumberedRow } from "@/lib/import/parse-excel";
import { validateBrandRows } from "@/lib/import/validate-brand-rows";
import type { RowError } from "@/lib/import/validate-province-city-rows";
import { toPersianDigits } from "@/lib/utils/format";
import { logActivity } from "@/lib/audit/log-activity";

const rowMessage = (e: RowError) => `سطر ${toPersianDigits(e.row)}: ${e.message}`;

const MAX_FILE_SIZE_BYTES = 1024 * 1024; // فهرست چند هزار برند هم از این کوچک‌تر است

export async function POST(request: Request) {
  const guard = await requireApiUser(PERMISSIONS.BRANDS_CREATE);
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
    return apiError("هیچ برندی در فایل نیست", { status: 422 });
  }

  const { hasColumns, brands, errors } = validateBrandRows(rows);
  if (!hasColumns) {
    return apiError("سطر اول فایل باید دو ستون «نام برند» و «اسلاگ» داشته باشد", { status: 422 });
  }
  if (brands.length === 0) {
    return apiError("هیچ سطر معتبری در فایل پیدا نشد", {
      status: 422,
      errors: { rows: errors.map(rowMessage) },
    });
  }

  await connectToDatabase();

  let summary: BrandImportSummary;
  try {
    summary = await importBrands(brands);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      return apiError("هم‌زمان برندی با همین اسلاگ ثبت شد؛ فایل را دوباره بارگذاری کنید", {
        status: 409,
      });
    }
    throw error;
  }

  await logActivity({
    actor: guard.user,
    action: "brands.imported",
    targetType: "Brand",
    description: `بارگذاری برندها از Excel: ${toPersianDigits(summary.added)} برند اضافه شد، ${toPersianDigits(summary.existing.length)} برند از قبل بود، ${toPersianDigits(errors.length)} سطر رد شد`,
  });

  return apiSuccess(
    {
      ...summary,
      rejectedRows: errors.map(rowMessage),
    },
    { message: "بارگذاری برندها انجام شد" },
  );
}

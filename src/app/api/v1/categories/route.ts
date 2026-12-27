import { connectToDatabase } from "@/lib/db/connect";
import { Category } from "@/models/Category";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { listCategories, nextSortOrder, reorderCategories } from "@/lib/categories/order";
import { requireApiUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { createCategorySchema, reorderCategoriesSchema } from "@/lib/validations/categories";
import { validateCategoryParent } from "@/lib/validations/category-depth";

export async function GET() {
  const guard = await requireApiUser(PERMISSIONS.CATEGORIES_READ);
  if (guard.response) return guard.response;

  await connectToDatabase();
  return apiSuccess(await listCategories());
}

/** ترتیب تازه دسته‌های یک والد. */
export async function PATCH(request: Request) {
  const guard = await requireApiUser(PERMISSIONS.CATEGORIES_UPDATE);
  if (guard.response) return guard.response;

  const parsed = reorderCategoriesSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("ترتیب ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  await reorderCategories(parsed.data.parentId, parsed.data.categoryIds);
  return apiSuccess(await listCategories(), { message: "ترتیب ذخیره شد" });
}

export async function POST(request: Request) {
  const guard = await requireApiUser(PERMISSIONS.CATEGORIES_CREATE);
  if (guard.response) return guard.response;

  const json = await request.json().catch(() => null);
  const parsed = createCategorySchema.safeParse(json);

  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();

  const existing = await Category.findOne({ slug: parsed.data.slug });
  if (existing) {
    return apiError("این Slug قبلاً استفاده شده است", {
      status: 409,
      errors: { slug: ["این Slug قبلاً استفاده شده است"] },
    });
  }

  const parentError = await validateCategoryParent(parsed.data.parentId);
  if (parentError) {
    return apiError(parentError, {
      status: 400,
      errors: { parentId: [parentError] },
    });
  }

  const isRoot = !parsed.data.parentId;
  // تصویر و «نمایش در صفحه اصلی» فقط برای دسته‌بندی سطح اول معنا
  // دارد — طبق درخواست صریح کارفرما. اگر زیردسته‌ای این مقادیر را
  // ارسال کرده باشد (مثلاً از یک Client قدیمی/دستکاری‌شده)، در
  // API نادیده گرفته می‌شود، نه فقط در UI مخفی.
  const imageFields = isRoot
    ? {
        imageUrl: parsed.data.imageUrl ?? null,
        imagePublicId: parsed.data.imagePublicId ?? null,
        imageBlurDataUrl: parsed.data.imageBlurDataUrl ?? null,
        showOnHomepage: parsed.data.showOnHomepage ?? false,
      }
    : { imageUrl: null, imagePublicId: null, imageBlurDataUrl: null, showOnHomepage: false };

  try {
    const category = await Category.create({
      ...parsed.data,
      parentId: parsed.data.parentId || null,
      sortOrder: await nextSortOrder(parsed.data.parentId || null),
      ...imageFields,
    });

    return apiSuccess(
      { id: category.id, name: category.name, slug: category.slug },
      { message: "دسته‌بندی با موفقیت ساخته شد", status: 201 },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "خطا در ساخت دسته‌بندی";
    return apiError(message, { status: 400 });
  }
}

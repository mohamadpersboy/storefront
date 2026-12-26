import type { z } from "zod";
import { connectToDatabase } from "@/lib/db/connect";
import { Product } from "@/models/Product";
import { Category } from "@/models/Category";
import { Brand } from "@/models/Brand";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { computeLivePrice, getLiveOffersByVariant, liveOfferKey } from "@/lib/cart/live-offers";
import { getPrepaidShippingError } from "@/lib/shipping/prepaid-guard";
import { toItemShippingMethod } from "@/lib/shipping/quote";
import { requireApiUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { toPersianDigits } from "@/lib/utils/format";
import { closePriceHistory } from "@/lib/price-history/store";
import { announceBackInStock, variantAvailability } from "@/lib/notifications/back-in-stock";
import { runInTransaction } from "@/lib/db/transaction";
import { keepVariantIds } from "@/lib/products/keep-variant-ids";
import { resolveVariantStock } from "@/lib/products/variant-stock";
import { keysToRelease, releaseMedia } from "@/lib/media/cleanup";
import { updateProductSchema } from "@/lib/validations/products";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiUser(PERMISSIONS.PRODUCTS_READ);
  if (guard.response) return guard.response;

  const { id } = await params;
  await connectToDatabase();

  const product = await Product.findById(id).lean();
  if (!product) {
    return apiError("محصول یافت نشد", { status: 404 });
  }

  const liveOffers = await getLiveOffersByVariant([String(product._id)]);

  return apiSuccess({
    id: String(product._id),
    title: product.title,
    slug: product.slug,
    description: product.description ?? "",
    technicalDescription: product.technicalDescription ?? "",
    technicalSpecifications: product.technicalSpecifications,
    category: String(product.category),
    brand: product.brand ? String(product.brand) : "",
    images: product.images,
    variants: product.variants.map((v) => ({
      id: String(v._id),
      unit: v.unit,
      colorId: v.colorId ? String(v.colorId) : null,
      attributes: v.attributes ?? [],
      sku: v.sku ?? "",
      price: v.price,
      discountPercent: v.discountPercent,
      discountAmount: v.discountAmount,
      finalPrice: computeLivePrice(v, liveOffers.get(liveOfferKey(product._id, v._id))),
      stock: v.stock,
      isActive: v.isActive,
    })),
    status: product.status,
    shippingMethod: toItemShippingMethod(product.shippingMethod),
    seo: product.seo ?? {},
  });
}

/**
 * خواندن موجودی و نوشتن محصول در یک Transaction است: اگر هم‌زمان سفارشی
 * موجودی را عوض کند، Mongo تعارض می‌دهد و همه چیز با عدد تازه تکرار می‌شود.
 */
function saveProduct(id: string, data: z.infer<typeof updateProductSchema>) {
  return runInTransaction(async (session) => {
    const saved = await Product.findById(id).session(session);
    if (!saved) return null;

    const previousKeys = saved.images.map((image) => image.publicId);
    const previousAvailability = variantAvailability(saved);

    const { variants: incoming, ...fields } = data;
    Object.assign(saved, fields);
    if (incoming) {
      const { variants, conflicts } = resolveVariantStock(incoming, saved.variants);
      if (conflicts.length > 0) return { conflicts };
      saved.set(
        "variants",
        keepVariantIds(variants, saved.variants.map((variant) => String(variant._id))),
      );
    }
    await saved.save();
    return { saved, previousKeys, previousAvailability };
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiUser(PERMISSIONS.PRODUCTS_UPDATE);
  if (guard.response) return guard.response;

  const { id } = await params;
  const json = await request.json().catch(() => null);
  const parsed = updateProductSchema.safeParse(json);

  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  const product = await Product.findById(id);

  if (!product) {
    return apiError("محصول یافت نشد", { status: 404 });
  }

  if (parsed.data.slug && parsed.data.slug !== product.slug) {
    const existing = await Product.findOne({
      slug: parsed.data.slug,
      _id: { $ne: product._id },
    });
    if (existing) {
      return apiError("این Slug قبلاً استفاده شده است", {
        status: 409,
        errors: { slug: ["این Slug قبلاً استفاده شده است"] },
      });
    }
  }

  if (parsed.data.category) {
    const categoryDoc = await Category.findById(parsed.data.category);
    if (!categoryDoc) {
      return apiError("دسته‌بندی انتخاب‌شده معتبر نیست", {
        status: 400,
        errors: { category: ["دسته‌بندی انتخاب‌شده معتبر نیست"] },
      });
    }
  }

  if (parsed.data.brand) {
    const brandDoc = await Brand.findById(parsed.data.brand);
    if (!brandDoc) {
      return apiError("برند انتخاب‌شده معتبر نیست", {
        status: 400,
        errors: { brand: ["برند انتخاب‌شده معتبر نیست"] },
      });
    }
  }

  if (parsed.data.shippingMethod === "prepaid") {
    const message = await getPrepaidShippingError();
    if (message) {
      return apiError(message, { status: 422, errors: { shippingMethod: [message] } });
    }
  }

  await closePriceHistory(product._id);

  let result: Awaited<ReturnType<typeof saveProduct>>;
  try {
    result = await saveProduct(id, parsed.data);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "خطا در ویرایش محصول";
    return apiError(message, { status: 400 });
  }
  if (!result) {
    return apiError("محصول یافت نشد", { status: 404 });
  }
  if (result.conflicts) {
    const sizes = result.conflicts.map((c) => `«${c.unit}» حالا ${toPersianDigits(c.stock)} عدد`);
    return apiError(
      `ذخیره نشد. موجودی بعد از باز شدن این صفحه عوض شده است: ${sizes.join("، ")}. عدد موجودی را بررسی کنید و دوباره ذخیره بزنید.`,
      {
        status: 409,
        // فرم با این عددها مبنای خودش را به‌روز می‌کند.
        errors: Object.fromEntries(result.conflicts.map((c) => [c.id, [String(c.stock)]])),
      },
    );
  }

  const { saved, previousKeys, previousAvailability } = result;
  await releaseMedia(keysToRelease(previousKeys, saved.images.map((image) => image.publicId)));
  await announceBackInStock(saved._id, previousAvailability);

  return apiSuccess(
    { id: saved.id, title: saved.title, slug: saved.slug },
    { message: "محصول با موفقیت ویرایش شد" },
  );
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireApiUser(PERMISSIONS.PRODUCTS_DELETE);
  if (guard.response) return guard.response;

  const { id } = await params;
  await connectToDatabase();

  const product = await Product.findById(id);
  if (!product) {
    return apiError("محصول یافت نشد", { status: 404 });
  }

  // Soft delete only — media images are intentionally NOT removed
  // here so a soft-deleted product can still be restored with its
  // images intact. Permanent deletion (and the matching media
  // cleanup) is a separate, not-yet-built admin action.
  product.deletedAt = new Date();
  await product.save();

  return apiSuccess({ id }, { message: "محصول حذف شد" });
}

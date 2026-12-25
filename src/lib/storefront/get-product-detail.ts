import { cache } from "react";
import { toItemShippingMethod, type ItemShippingMethod } from "@/lib/shipping/quote";
import { connectToDatabase } from "@/lib/db/connect";
import { Product, type IProductVariant } from "@/models/Product";
// این Import ظاهراً بلااستفاده است، اما ضروری است: `.populate({path:
// "brand"})` پایین‌تر به این نیاز دارد که Mongoose مدل "Brand" را از
// قبل ثبت کرده باشد. `Category`/`Color` تصادفاً از مسیر
// `homepage-products.ts` (زیر) ثبت می‌شوند، اما هیچ‌جای دیگر این
// فایل/زنجیره Import آن، مدل Brand را نمی‌آورد. روی هر Cold Start
// سرورلس که این صفحه اولین درخواستی باشد که به این Bundle می‌رسد
// (یعنی مسیرهایی که Brand را مستقیم Import می‌کنند — مثل صفحه اصلی —
// هنوز در همان Instance اجرا نشده باشند)، این باعث
// `MissingSchemaError: Schema hasn't been registered for model
// "Brand"` می‌شود — دقیقاً همان خطای Production گزارش‌شده روی صفحه
// جزئیات محصول.
import "@/models/Brand";
import { computeLivePrice, getLiveOffersByVariant, liveOfferKey } from "@/lib/cart/live-offers";
import {
  getActiveAmazingOffersByProductId,
  pickRepresentativeVariant,
} from "@/lib/storefront/homepage-products";
import type { ProductGalleryImage } from "@/components/storefront/product-image-gallery";

export type ProductDetailVariant = {
  id: string;
  unit: string;
  colorName: string | null;
  colorHex: string | null;
  attributes: { name: string; value: string }[];
  price: number;
  finalPrice: number;
  stock: number;
  isActive: boolean;
};

export type ProductDetailCategory = { name: string; slug: string };

export type ProductDetailData = {
  id: string;
  slug: string;
  title: string;
  /** عنوان و توضیح اختصاصی گوگل از فرم محصول (`Product.seo`)؛ خالی = `null`. */
  seo: { title: string | null; description: string | null };
  images: ProductGalleryImage[];
  /**
   * دسته‌بندی محصول به‌ترتیب سلسله‌مراتب — طبق دستور صریح کارفرما:
   * اگر دسته‌بندی محصول یک والد هم داشته باشد (فقط تا سطح دوم؛
   * دسته‌بندی‌های این پروژه حداکثر دو سطح‌اند، نگاه کنید مدل
   * `Category`)، هر دو کنار هم برگردانده می‌شوند — عنصر ۰ = والد
   * (اگر وجود داشته باشد)، آخرین عنصر = خودِ دسته‌بندی محصول. هرکدام
   * به‌عنوان یک Chip لینک‌شده به `/categories/{slug}` نمایش داده
   * می‌شود (نگاه کنید `ProductInfoHeader`).
   */
  categories: ProductDetailCategory[];
  /** فقط اگر محصول برند داشته باشد (`Product.brand`)؛ در غیر این صورت `null`. */
  brandName: string | null;
  description: string | null;
  /** ویژگی‌های فنی *عمومی محصول* (`Product.technicalSpecifications`، فیلدهای `key`/`value`). */
  technicalSpecifications: { key: string; value: string }[];
  /** پیش‌کرایه یا پس‌کرایه؛ محصول قدیمی بدون این فیلد = پس‌کرایه. */
  shippingMethod: ItemShippingMethod;
  /**
   * ملاحظات فنی آزاد (`Product.technicalDescription`) — جدا از
   * `description` بالا و جدا از جدول `technicalSpecifications`؛ فقط
   * اگر محصول این فیلد را پر کرده باشد مقدار دارد.
   */
  technicalDescription: string | null;
  variants: ProductDetailVariant[];
  /** شناسه Variant نماینده (`pickRepresentativeVariant`) — انتخاب اولیه در Variant Selector. */
  defaultVariantId: string | null;
  /**
   * قیمت نمایشی اولیه — از همان Variant نماینده. بعد از انتخاب
   * کاربر در `ProductPurchasePanel`، قیمت نمایشی از روی خودِ
   * `variants` (Client-side) دوباره محاسبه می‌شود؛ این مقدار فقط
   * برای اولین Render (قبل از هر تعامل) است.
   */
  price: { basePrice: number; finalPrice: number } | null;
  /**
   * فقط اگر همین محصول همین الان یک Amazing Offer فعال هم داشته
   * باشد پر می‌شود؛ در غیر این صورت `null`. برای برچسب «پیشنهاد
   * شگفت‌انگیز» + تایمر بالای گالری تصاویر (`ProductAmazingOfferBanner`)
   * — طبق همان قانون «هر جا کارتی وجود داشته باشه» که در
   * `getActiveAmazingOffersByProductId` مستند شده، صفحه جزئیات
   * محصول هم باید همین برچسب را نشان بدهد.
   */
  amazingOffer: { startAt: string; endAt: string } | null;
};

/** فیلدهای لازم برای این فاز. */
const PRODUCT_DETAIL_FIELDS =
  "slug title seo images variants description technicalSpecifications technicalDescription category brand shippingMethod";

type LeanParentCategoryRef = { _id: unknown; name: string; slug: string } | null;
type LeanCategoryRef =
  | { _id: unknown; name: string; slug: string; parentId: LeanParentCategoryRef }
  | null;
type LeanBrandRef = { _id: unknown; name: string } | null;
type LeanColorRef = { _id: unknown; name: string; hexCode: string } | null;

function isPopulatedRef<T>(value: unknown): value is T {
  return !!value && typeof value === "object";
}

/**
 * محصول منتشرشده را با `slug` می‌خواند — مستقیم از DB (نه از
 * `/api/v1/products` که Route داشبوردی و Authorization-Protected
 * است)، هم‌الگو با بقیهٔ صفحات Storefront (`homepage-products.ts`).
 *
 * فقط محصول `status: "published"` برگردانده می‌شود؛ محصولات Draft/
 * Archived برای بازدیدکننده باید مثل موجودنبودن باشند (۴۰۴)، نه
 * نمایش داده شوند.
 *
 * `imageBlurDataUrl` فعلاً برای هیچ تصویر محصولی وجود ندارد (برخلاف
 * Banner/Category) — مدل `Product.images` این فیلد را ندارد. پس
 * همیشه `null` برمی‌گردد؛ خودِ `ProductImageGallery` به‌جای Mesh
 * Blur واقعی از یک Placeholder سبک استفاده می‌کند. افزودن این فیلد
 * به مدل + جریان آپلود Dashboard یک تصمیم معماری جداست (خارج از
 * Scope همین فاز).
 *
 * **بدون «خاستگاه» (Origin):** برخلاف رفرنس میوه‌فروشی کارفرما، نه
 * `Product` و نه `Brand`/`Category` هیچ فیلد مکان/خاستگاهی ندارند —
 * پس این خط عمداً اضافه نشده.
 */
// `cache`: صفحه و `generateMetadata` در یک درخواست فقط یک بار دیتابیس را می‌خوانند.
export const getProductDetailBySlug = cache(async (
  slug: string,
): Promise<ProductDetailData | null> => {
  await connectToDatabase();

  const product = await Product.findOne({ slug, status: "published" })
    .select(PRODUCT_DETAIL_FIELDS)
    .populate<{ category: LeanCategoryRef }>({
      path: "category",
      select: "name slug parentId",
      populate: { path: "parentId", select: "name slug" },
    })
    .populate<{ brand: LeanBrandRef }>({ path: "brand", select: "name" })
    .populate<{ "variants.colorId": LeanColorRef }>({
      path: "variants.colorId",
      select: "name hexCode",
    })
    .lean();

  if (!product) return null;

  const offerByProductId = await getActiveAmazingOffersByProductId([product._id]);
  const activeOffer = offerByProductId.get(String(product._id));

  // همان قیمتی که سبد و سفارش می‌گیرند (`live-offers.ts`).
  const liveOffers = await getLiveOffersByVariant([String(product._id)]);
  const livePrice = (variant: IProductVariant) =>
    computeLivePrice(variant, liveOffers.get(liveOfferKey(product._id, variant._id)));

  // کارت محصول و بنر، شگفت‌انگیزِ همین اندازه را تبلیغ می‌کنند؛ پس صفحه با همان باز می‌شود.
  const offerVariant = activeOffer
    ? (product.variants ?? []).find(
        (variant) =>
          String(variant._id) === String(activeOffer.variantId) && variant.isActive && variant.stock > 0,
      )
    : undefined;
  const representativeVariant = offerVariant ?? pickRepresentativeVariant(product.variants ?? []);
  const price = representativeVariant
    ? { basePrice: representativeVariant.price, finalPrice: livePrice(representativeVariant) }
    : null;

  const variants: ProductDetailVariant[] = (product.variants ?? []).map((variant) => {
    const color = isPopulatedRef<NonNullable<LeanColorRef>>(variant.colorId)
      ? variant.colorId
      : null;

    return {
      id: String(variant._id),
      unit: variant.unit,
      colorName: color?.name ?? null,
      colorHex: color?.hexCode ?? null,
      attributes: (variant.attributes ?? []).map((attribute) => ({
        name: attribute.name,
        value: attribute.value,
      })),
      price: variant.price,
      finalPrice: livePrice(variant),
      stock: variant.stock,
      isActive: variant.isActive,
    };
  });

  const categoryRef = isPopulatedRef<NonNullable<LeanCategoryRef>>(product.category)
    ? product.category
    : null;
  const parentCategoryRef = isPopulatedRef<NonNullable<LeanParentCategoryRef>>(
    categoryRef?.parentId,
  )
    ? categoryRef.parentId
    : null;

  const categories: ProductDetailCategory[] = [];
  if (parentCategoryRef) {
    categories.push({ name: parentCategoryRef.name, slug: parentCategoryRef.slug });
  }
  if (categoryRef) {
    categories.push({ name: categoryRef.name, slug: categoryRef.slug });
  }

  const brandRef = isPopulatedRef<NonNullable<LeanBrandRef>>(product.brand) ? product.brand : null;

  return {
    id: String(product._id),
    slug: product.slug,
    title: product.title,
    seo: {
      title: product.seo?.title?.trim() || null,
      description: product.seo?.description?.trim() || null,
    },
    images: (product.images ?? []).map((image) => ({
      url: image.url,
      blurDataUrl: null,
    })),
    categories,
    brandName: brandRef?.name ?? null,
    description: product.description?.trim() || null,
    technicalSpecifications: (product.technicalSpecifications ?? []).map((spec) => ({
      key: spec.key,
      value: spec.value,
    })),
    technicalDescription: product.technicalDescription?.trim() || null,
    shippingMethod: toItemShippingMethod(product.shippingMethod),
    variants,
    defaultVariantId: representativeVariant ? String(representativeVariant._id) : null,
    price,
    amazingOffer: activeOffer
      ? { startAt: activeOffer.startAt.toISOString(), endAt: activeOffer.endAt.toISOString() }
      : null,
  };
});

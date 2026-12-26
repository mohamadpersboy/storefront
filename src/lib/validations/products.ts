import { z } from "zod";
import { ITEM_SHIPPING_METHODS } from "@/lib/shipping/quote";
import { isMediaAssetForFolder } from "@/lib/media/validation";

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const variantAttributeSchema = z.object({
  name: z.string().trim().min(1, "نام ویژگی الزامی است"),
  value: z.string().trim().min(1, "مقدار ویژگی الزامی است"),
});

const variantSchema = z.object({
  unit: z.string().trim().min(1, "واحد فروش الزامی است"),
  colorId: z
    .string()
    .regex(objectIdRegex, "رنگ انتخاب‌شده معتبر نیست")
    .nullable()
    .optional(),
  attributes: z.array(variantAttributeSchema).default([]),
  sku: z.string().trim().optional(),
  price: z.number().min(0, "قیمت نمی‌تواند منفی باشد"),
  discountPercent: z.number().min(0).max(100).default(0),
  discountAmount: z.number().min(0).default(0),
  stock: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
  /** اولویت این Variant — عدد کوچک‌تر یعنی اولویت بیشتر. */
  sortOrder: z.number().int().default(0),
});

const technicalSpecSchema = z.object({
  key: z.string().trim().min(1),
  value: z.string().trim().min(1),
});

const imageSchema = z.object({
  url: z.string().url(),
  publicId: z.string().min(1),
  /** پیش‌نمایشی که `POST /api/v1/uploads` همراه تصویر برمی‌گرداند. */
  blurDataUrl: z
    .string()
    .max(2000)
    .regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/, "پیش‌نمایش تصویر معتبر نیست")
    .nullish(),
}).superRefine((image, ctx) => {
  if (!isMediaAssetForFolder(image.url, image.publicId, "products")) {
    ctx.addIssue({ code: "custom", path: ["publicId"], message: "تصویر باید از آپلودر محصولات باشد" });
  }
});

export const createProductSchema = z.object({
  title: z.string().trim().min(2, "عنوان محصول باید حداقل ۲ حرف باشد"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug فقط می‌تواند شامل حروف انگلیسی، عدد و خط تیره باشد"),
  description: z.string().trim().optional(),
  technicalDescription: z.string().trim().optional(),
  technicalSpecifications: z.array(technicalSpecSchema).default([]),
  category: z.string().regex(objectIdRegex, "دسته‌بندی معتبر نیست"),
  /** برند — مستقل از دسته‌بندی، اختیاری (محصول می‌تواند بدون برند باشد). */
  brand: z.string().regex(objectIdRegex, "برند معتبر نیست").nullable().optional(),
  images: z.array(imageSchema).max(10, "حداکثر ۱۰ تصویر مجاز است").default([]),
  variants: z
    .array(variantSchema)
    .min(1, "حداقل یک Variant لازم است"),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  /** اولویت نمایش در ردیف‌های Storefront — عدد کوچک‌تر یعنی زودتر نمایش داده می‌شود. */
  sortOrder: z.number().int().default(0),
  /**
   * عمداً بدون `default`: در ویرایش، نبودن این فیلد نباید انتخاب قبلی را
   * به پس‌کرایه برگرداند. پیش‌فرض محصول تازه در خود مدل است.
   */
  shippingMethod: z.enum(ITEM_SHIPPING_METHODS).optional(),
  seo: z
    .object({
      title: z.string().trim().optional(),
      description: z.string().trim().optional(),
    })
    .default({}),
});

export const updateProductSchema = createProductSchema.partial().extend({
  variants: z
    .array(
      variantSchema.extend({
        /** شناسه اندازه موجود؛ اندازه تازه آن را ندارد (`keepVariantIds`). */
        id: z.string().regex(objectIdRegex, "شناسه Variant معتبر نیست").toLowerCase().optional(),
        /** موجودی هنگام باز شدن فرم (`resolveVariantStock`). */
        initialStock: z.number().int().min(0).optional(),
      }),
    )
    .min(1, "حداقل یک Variant لازم است")
    .optional(),
});

export const productsListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(100).optional(),
  category: z.string().regex(objectIdRegex).optional(),
  brand: z.string().regex(objectIdRegex).optional(),
  status: z.enum(["draft", "published", "archived"]).optional(),
  /** Only products with at least one variant carrying a discount (§24). */
  hasDiscount: z.coerce.boolean().optional(),
});

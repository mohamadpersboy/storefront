import type { MetadataRoute } from "next";
import { connectToDatabase } from "@/lib/db/connect";
import { absoluteUrl, PUBLIC_STATIC_PATHS } from "@/lib/seo/site";
import { Category } from "@/models/Category";
import { Product } from "@/models/Product";

/**
 * هنگام Build دیتابیس واقعی نیست، پس فایل در لحظه درخواست ساخته می‌شود.
 * خطای دیتابیس عمداً پرتاب می‌شود: پاسخ ۵۰۰ یعنی گوگل بعداً دوباره می‌آید،
 * ولی نقشه ناقص یعنی محصولات از گوگل حذف می‌شوند.
 */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connectToDatabase();
  const [categories, products] = await Promise.all([
    Category.find({ isActive: true }).select("slug updatedAt").sort({ _id: 1 }).lean(),
    Product.find({ status: "published", deletedAt: null }).select("slug updatedAt").sort({ _id: 1 }).lean(),
  ]);

  return [
    ...PUBLIC_STATIC_PATHS.map((path) => ({ url: absoluteUrl(path) })),
    ...categories.map((category) => ({
      url: absoluteUrl(`/categories/${encodeURIComponent(category.slug)}`),
      lastModified: category.updatedAt,
    })),
    ...products.map((product) => ({
      url: absoluteUrl(`/products/${encodeURIComponent(product.slug)}`),
      lastModified: product.updatedAt,
    })),
  ];
}

import type { Metadata } from "next";
import { publicPageMetadata } from "./site";

type ProductForMetadata = {
  slug: string;
  title: string;
  description: string | null;
  seo: { title: string | null; description: string | null };
  images: { url: string }[];
};

/** اولویت با متن اختصاصی فرم محصول است؛ بعد عنوان و توضیح خود محصول. */
export function buildProductMetadata(product: ProductForMetadata): Metadata {
  return publicPageMetadata({
    title: product.seo.title ?? product.title,
    description:
      product.seo.description ??
      product.description ??
      `خرید ${product.title} از فروشگاه اینترنتی فرش سقطچی؛ مشاهده قیمت، ویژگی‌ها و نظر خریداران.`,
    path: `/products/${encodeURIComponent(product.slug)}`,
    image: product.images[0]?.url,
  });
}

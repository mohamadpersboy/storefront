import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo/site";

/**
 * فقط پنل و API بسته‌اند. بقیه بخش‌های خصوصی عمداً اینجا نیستند: گوگل باید
 * بتواند هدر `noindex` آن‌ها را بخواند، وگرنه آدرس خالی‌شان ممکن است بماند.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/dashboard", "/api/"] },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}

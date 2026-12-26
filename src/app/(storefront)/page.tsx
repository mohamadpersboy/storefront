import { MobileTopBar } from "@/components/storefront/mobile-top-bar";
import type { SupportContactData } from "@/components/storefront/support-popup";
import { HeroSlider, type HeroBannerSlide } from "@/components/storefront/hero-slider";
import {
  CategoryShortcuts,
  type HomepageCategory,
} from "@/components/storefront/category-shortcuts";
import { FreeShippingBanner } from "@/components/storefront/free-shipping-banner";
import { BrandsSection, type HomepageBrand } from "@/components/storefront/brands-section";
import { AmazingOffersSection } from "@/components/storefront/amazing-offers-section";
import { SellerPicksSection } from "@/components/storefront/seller-picks-section";
import { BestSellersSection } from "@/components/storefront/best-sellers-section";
import { LatestProductsSection } from "@/components/storefront/latest-products-section";
import { CategoryProductsSection } from "@/components/storefront/category-products-section";
import type { ProductCardData } from "@/components/storefront/product-card";
import { FeaturesRow } from "@/components/storefront/features-row";
import { AboutUsCard } from "@/components/storefront/about-us-card";
import { Footer, type FooterSocialLink } from "@/components/storefront/footer";
import { connectToDatabase } from "@/lib/db/connect";
import { rethrowIfIsrStrictDbError } from "@/lib/db/isr-strict";
import { Banner } from "@/models/Banner";
import { Category } from "@/models/Category";
import { Brand } from "@/models/Brand";
import { getShippingSettings } from "@/models/ShippingSettings";
import { getSocialLinks } from "@/models/SocialLinks";
import { getAboutUs } from "@/models/AboutUs";
import { getContactUs } from "@/models/ContactUs";
import {
  getAmazingOfferProductCards,
  getBestSellerProductCards,
  getLatestProductCards,
  getPriorityCategorySections,
  type CategoryProductSection,
} from "@/lib/storefront/homepage-products";
import { getSellerPickCards } from "@/lib/seller-picks/store";
import { publicPageMetadata } from "@/lib/seo/site";

const HOME_TITLE = "فرش سقطچی | فروشگاه تخصصی فرش";

export const metadata = {
  ...publicPageMetadata({
    title: HOME_TITLE,
    description:
      "فروشگاه اینترنتی تخصصی فرش ماشینی، موکت، تابلو فرش، پادری و محصولات مرتبط.",
    path: "/",
  }),
  title: { absolute: HOME_TITLE },
};

/**
 * بنرها مستقیماً از DB خوانده می‌شوند (نه یک Fetch HTTP به
 * `/api/v1/banners` از داخل خود Server) — الگوی متداول Next.js
 * برای Server Component هایی که به داده داخلی پروژه نیاز دارند؛
 * از یک Round-trip شبکه اضافه به خودِ سرور جلوگیری می‌کند. همان
 * API عمومی `/api/v1/banners` برای مصرف‌کننده‌های بیرونی/آینده
 * (مثلاً یک اپ موبایل جدا) همچنان در دسترس می‌ماند.
 */
/**
 * `revalidate = 60`: صفحه اصلی به‌صورت ISR هر ۶۰ ثانیه دوباره
 * Generate می‌شود. بدون این، Next.js چون هیچ API پویا (cookies/
 * headers) استفاده نمی‌کند، این صفحه را کاملاً Static در زمان
 * Build می‌سازد — یعنی وقتی ادمین از Dashboard بنر جدید اضافه یا
 * ویرایش کند، بدون Deploy مجدد در Storefront دیده نمی‌شود. ۶۰
 * ثانیه یک تعادل معقول بین Performance (بند ۱۵ Master Workflow)
 * و به‌روز بودن محتوای مدیریت‌شده از Dashboard است.
 */
export const revalidate = 60;

async function getActiveBanners(): Promise<HeroBannerSlide[]> {
  try {
    await connectToDatabase();
    const banners = await Banner.find({ isActive: true })
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean();

    return banners.map((b) => ({
      id: String(b._id),
      title: b.title,
      subtitle: b.subtitle,
      ctaLabel: b.ctaLabel,
      href: b.href,
      imageUrl: b.imageUrl,
      imageBlurDataUrl: b.imageBlurDataUrl,
    }));
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    // اگر DB در دسترس نبود، صفحه اصلی نباید خراب شود — فقط
    // Hero Slider نمایش داده نمی‌شود (خودش `banners.length === 0`
    // را مدیریت می‌کند).
    return [];
  }
}

async function getHomepageCategories(): Promise<HomepageCategory[]> {
  try {
    await connectToDatabase();
    const categories = await Category.find({
      parentId: null,
      isActive: true,
      showOnHomepage: true,
    })
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean();

    return categories.map((c) => ({
      id: String(c._id),
      name: c.name,
      slug: c.slug,
      imageUrl: c.imageUrl,
      imageBlurDataUrl: c.imageBlurDataUrl,
    }));
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return [];
  }
}

async function getHomepageBrands(): Promise<HomepageBrand[]> {
  try {
    await connectToDatabase();
    const brands = await Brand.find({
      isActive: true,
      showOnHomepage: true,
    })
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean();

    return brands.map((b) => ({
      id: String(b._id),
      name: b.name,
      slug: b.slug,
      imageUrl: b.imageUrl,
      imageBlurDataUrl: b.imageBlurDataUrl,
    }));
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return [];
  }
}

/**
 * اگر تنظیمات ارسال هنوز در Dashboard مشخص/فعال نشده باشد،
 * `null` برمی‌گردد — طبق درخواست صریح کارفرما («اگه در دشبورد
 * تعیین نکردیم، تو حتماً اضافه کن») این قابلیت به‌صورت Singleton
 * Settings (هم‌الگو با `DiscountSettings`) اضافه شد، اما پیش‌فرض
 * غیرفعال است تا Storefront هرگز یک وعده «ارسال رایگان» ساختگی
 * نشان ندهد.
 */
async function getFreeShippingThreshold(): Promise<number | null> {
  try {
    await connectToDatabase();
    const settings = await getShippingSettings();
    return settings.freeShippingEnabled ? settings.freeShippingThreshold : null;
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return null;
  }
}

async function getActiveSocialLinks(): Promise<FooterSocialLink[]> {
  try {
    await connectToDatabase();
    const settings = await getSocialLinks();
    return settings.links
      .filter((link) => link.isActive && link.url.trim().length > 0)
      .map((link) => ({ platform: link.platform, url: link.url }));
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return [];
  }
}

async function getAboutUsContent(): Promise<{ title: string; content: string }> {
  try {
    await connectToDatabase();
    const about = await getAboutUs();
    return { title: about.title, content: about.content };
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return { title: "", content: "" };
  }
}

async function getSupportContactSafe(): Promise<SupportContactData> {
  const empty: SupportContactData = {
    phone: "",
    supportAdminLink: "",
    telegramLink: "",
    whatsappLink: "",
    rubikaLink: "",
    eitaaLink: "",
  };
  try {
    await connectToDatabase();
    const contact = await getContactUs();
    return {
      phone: contact.phone,
      supportAdminLink: contact.supportAdminLink,
      telegramLink: contact.telegramLink,
      whatsappLink: contact.whatsappLink,
      rubikaLink: contact.rubikaLink,
      eitaaLink: contact.eitaaLink,
    };
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return empty;
  }
}

/**
 * سه ردیف محصول صفحه اصلی (شگفت‌انگیزها/پرفروش‌ترین‌ها/جدیدترین‌ها)
 * دیگر Mock نیستند — منطق واقعی Query در
 * `src/lib/storefront/homepage-products.ts` است؛ اینجا فقط طبق
 * همان الگوی بقیهٔ Getterهای همین فایل با `try/catch` پوشانده
 * می‌شوند تا نبود/خرابی موقت DB باعث از کار افتادن کل صفحهٔ اصلی
 * نشود — فقط همان ردیف خالی نمایش داده می‌شود (خودش `items.length
 * === 0` را مدیریت می‌کند).
 */
async function getAmazingOffersSafe(): Promise<ProductCardData[]> {
  try {
    await connectToDatabase();
    return await getAmazingOfferProductCards();
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return [];
  }
}

async function getSellerPicksSafe(): Promise<ProductCardData[]> {
  try {
    await connectToDatabase();
    return (await getSellerPickCards(1, 8)).items;
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return [];
  }
}

async function getBestSellersSafe(): Promise<ProductCardData[]> {
  try {
    await connectToDatabase();
    return await getBestSellerProductCards();
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return [];
  }
}

async function getLatestProductsSafe(): Promise<ProductCardData[]> {
  try {
    await connectToDatabase();
    return await getLatestProductCards();
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return [];
  }
}

/**
 * دسته‌بندی‌های سطح اول با «اولویت نمایش» (`sortOrder`) دقیقاً صفر
 * — طبق درخواست صریح کارفرما، هرکدام یک ردیف/کروسل محصول مستقل مثل
 * «پرفروش‌ترین‌ها»/«جدیدترین‌ها» می‌گیرند. تعدادشان از قبل مشخص
 * نیست (صفر تا چند دسته)، پس در JSX پایین با `.map` رندر می‌شوند،
 * نه یک Prop ثابت مثل بقیهٔ ردیف‌ها.
 */
async function getPriorityCategorySectionsSafe(): Promise<CategoryProductSection[]> {
  try {
    await connectToDatabase();
    return await getPriorityCategorySections();
  } catch (error) {
    rethrowIfIsrStrictDbError(error);
    return [];
  }
}

export default async function StorefrontHomePage() {
  const [
    banners,
    categories,
    brands,
    freeShippingThreshold,
    socialLinks,
    aboutUs,
    supportContact,
    amazingOffers,
    sellerPicks,
    bestSellers,
    latestProducts,
    priorityCategorySections,
  ] = await Promise.all([
    getActiveBanners(),
    getHomepageCategories(),
    getHomepageBrands(),
    getFreeShippingThreshold(),
    getActiveSocialLinks(),
    getAboutUsContent(),
    getSupportContactSafe(),
    getAmazingOffersSafe(),
    getSellerPicksSafe(),
    getBestSellersSafe(),
    getLatestProductsSafe(),
    getPriorityCategorySectionsSafe(),
  ]);

  return (
    <>
      <MobileTopBar support={supportContact} />
      <HeroSlider banners={banners} />
      <CategoryShortcuts categories={categories} />
      {freeShippingThreshold !== null ? (
        <FreeShippingBanner threshold={freeShippingThreshold} />
      ) : null}
      <BrandsSection brands={brands} />
      <AmazingOffersSection items={amazingOffers} />
      <SellerPicksSection items={sellerPicks} />
      <BestSellersSection items={bestSellers} />
      <LatestProductsSection items={latestProducts} />
      {priorityCategorySections.map((section) => (
        <CategoryProductsSection
          key={section.id}
          title={section.name}
          seeAllHref={`/categories/${section.slug}`}
          items={section.items}
        />
      ))}
      <FeaturesRow />
      <AboutUsCard title={aboutUs.title} content={aboutUs.content} />
      <Footer socialLinks={socialLinks} />
    </>
  );
}

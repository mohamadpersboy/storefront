import Link from "next/link";
import type { ProductDetailCategory } from "@/lib/storefront/get-product-detail";

type ProductInfoHeaderProps = {
  title: string;
  categories: ProductDetailCategory[];
  brandName: string | null;
};

/**
 * بخش «دسته‌بندی + برند + عنوان» صفحه جزئیات محصول — Server
 * Component ساده (بدون تعامل). قیمت/موجودی از اینجا حذف شد و به
 * `ProductPurchasePanel` منتقل شد چون حالا به Variant انتخاب‌شده
 * وابسته و Client-side است (قبلاً یک عدد ثابت/نماینده بود).
 *
 * **دسته‌بندی‌ها (طبق دستور صریح کارفرما):** هرکدام یک Chip
 * لینک‌شده به `/categories/{slug}` است، نه فقط متن ساده. اگر
 * دسته‌بندی محصول یک والد هم داشته باشد (حداکثر دو سطح در این
 * پروژه)، هر دو کنار هم نمایش داده می‌شوند — `categories[0]` والد
 * (اگر باشد)، آخرین عضو خودِ دسته‌بندی محصول (نگاه کنید
 * `getProductDetailBySlug`).
 *
 * **نکته مهم:** صفحه مقصد `/categories/{slug}` هنوز در Storefront
 * ساخته نشده (فقط `category-shortcuts.tsx` صفحه اصلی هم از قبل به
 * همین مسیر لینک می‌داد، بدون این‌که آن صفحه وجود داشته باشد — یک
 * حفرهٔ از قبل موجود در پروژه، نه چیزی که همین‌جا ایجاد شده باشد).
 * ساختن خودِ آن صفحه (فهرست محصولات یک دسته‌بندی) یک ماژول کاملاً
 * جدا و به‌اندازه صفحه محصول است؛ منتظر دستور/تأیید جدا برای آن.
 *
 * **برند:** یک Chip جدا (Outline لاجوردی تم + پس‌زمینهٔ کم‌رنگ `--color-primary-soft`؛ بازخورد کاربر)، با عنوان «برند: نام‌برند» — فقط اگر محصول
 * برند داشته باشد (`Product.brand`)، وگرنه چیزی رندر نمی‌شود.
 *
 * ردیف Chipها همیشه یک خط است؛ اگر جا نشود تا لبهٔ صفحه ادامه پیدا
 * می‌کند و با کشیدن افقی، بدون نوار اسکرول، دیده می‌شود (FIX-058).
 */
export function ProductInfoHeader({ title, categories, brandName }: ProductInfoHeaderProps) {
  const hasChips = categories.length > 0 || brandName;

  return (
    <section className="px-4 pt-4 tab:mx-auto tab:max-w-md tab:px-6">
      {hasChips && (
        <div className="-mx-4 mb-2 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] tab:-mx-6 tab:px-6 [&::-webkit-scrollbar]:hidden">
          {categories.map((category) => (
            <Link
              key={category.slug}
              href={`/categories/${category.slug}`}
              className="shrink-0 whitespace-nowrap rounded-full border border-transparent bg-gray-200 px-2.5 py-1 text-[11px] font-medium text-gray-600 active:bg-gray-300"
            >
              {category.name}
            </Link>
          ))}
          {brandName && (
            <span className="shrink-0 whitespace-nowrap rounded-full border border-[var(--color-primary)] bg-[var(--color-primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-primary)]">
              برند: {brandName}
            </span>
          )}
        </div>
      )}
      <h1 className="text-base font-bold leading-6 text-[var(--sf-ink)]">{title}</h1>
    </section>
  );
}

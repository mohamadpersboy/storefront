import { ThumbsUp } from "lucide-react";
import { SectionHeader } from "@/components/storefront/section-header";
import { ProductCard, type ProductCardData } from "@/components/storefront/product-card";

/** کروسل «پیشنهاد فروشنده» صفحه اصلی؛ محصول و ترتیب را مدیر در پنل انتخاب می‌کند. */
export function SellerPicksSection({ items }: { items: ProductCardData[] }) {
  if (items.length === 0) return null;

  return (
    <section className="pt-8">
      <div className="px-4 tab:px-6">
        <SectionHeader
          title="پیشنهاد فروشنده"
          icon={ThumbsUp}
          iconBgClassName="bg-[var(--sf-accent-soft)]"
          iconColorClassName="text-[var(--sf-accent)]"
          titleColorClassName="text-black"
          seeAllHref="/seller-picks"
          seeAllLabel="مشاهده بیشتر"
          seeAllClassName="text-black text-xs"
        />
      </div>

      <div className="mt-3 flex overflow-x-auto pe-4 [scrollbar-width:none] ps-4 tab:pe-6 tab:ps-6 [&::-webkit-scrollbar]:hidden">
        {items.map((item) => (
          <ProductCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}

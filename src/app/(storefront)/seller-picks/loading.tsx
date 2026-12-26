import { PageHeader } from "@/components/storefront/page-header";
import { ProductGridSkeleton } from "@/components/storefront/product-grid";

export default function SellerPicksLoading() {
  return (
    <div>
      <PageHeader title="پیشنهاد فروشنده" />
      <div className="px-4 py-4 tab:px-6">
        <ProductGridSkeleton />
      </div>
    </div>
  );
}

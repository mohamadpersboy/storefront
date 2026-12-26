import { ThumbsUp } from "lucide-react";
import { CategoryPagination } from "@/components/storefront/category-pagination";
import { EmptyState } from "@/components/storefront/empty-state";
import { PageHeader } from "@/components/storefront/page-header";
import { ProductGrid } from "@/components/storefront/product-grid";
import { connectToDatabase } from "@/lib/db/connect";
import { getSellerPickCards } from "@/lib/seller-picks/store";
import { publicPageMetadata } from "@/lib/seo/site";
import { parsePageParam } from "@/lib/utils/pagination";
import { CATEGORY_PAGE_SIZE } from "@/lib/validations/storefront-category-products";

const BASE_PATH = "/seller-picks";
const TITLE = "پیشنهاد فروشنده";

type SellerPicksPageProps = { searchParams: Promise<{ page?: string | string[] }> };

async function readPage(searchParams: SellerPicksPageProps["searchParams"]): Promise<number> {
  const { page } = await searchParams;
  return parsePageParam(Array.isArray(page) ? page[0] : page);
}

export async function generateMetadata({ searchParams }: SellerPicksPageProps) {
  const page = await readPage(searchParams);
  return publicPageMetadata({
    title: TITLE,
    description: "محصول‌های پیشنهادی فروشگاه فرش سقطچی: فرش، موکت، تابلو فرش و پادری با قیمت روز.",
    path: page > 1 ? `${BASE_PATH}?page=${page}` : BASE_PATH,
  });
}

export default async function SellerPicksPage({ searchParams }: SellerPicksPageProps) {
  const requestedPage = await readPage(searchParams);
  await connectToDatabase();
  const { items, page, totalPages } = await getSellerPickCards(requestedPage, CATEGORY_PAGE_SIZE);

  return (
    <div>
      <PageHeader title={TITLE} />
      <div className="px-4 py-4 tab:px-6">
        {items.length > 0 ? (
          <>
            <ProductGrid items={items} />
            <div className="mt-6 flex justify-center">
              <CategoryPagination basePath={BASE_PATH} page={page} totalPages={totalPages} />
            </div>
          </>
        ) : (
          <EmptyState
            icon={ThumbsUp}
            title="فعلاً پیشنهادی نداریم"
            description="بقیه محصول‌های فروشگاه را ببینید."
            actionLabel="مشاهده محصولات"
            actionHref="/categories/all"
          />
        )}
      </div>
    </div>
  );
}

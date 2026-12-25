import { readPriceHistory } from "./store";
import { buildPriceChart, type PriceChartData } from "./view";

/** خطا صفحه محصول را خراب نمی‌کند: نتیجه خالی است و کارت پیام می‌دهد. */
export async function getProductPriceCharts(
  productId: string,
): Promise<Record<string, PriceChartData | null>> {
  try {
    const history = await readPriceHistory(productId);
    const now = new Date();
    return Object.fromEntries(
      [...history].map(([variantId, points]) => [variantId, buildPriceChart(points, now)]),
    );
  } catch (error) {
    console.error("getProductPriceCharts failed:", error);
    return {};
  }
}

import { connectToDatabase } from "@/lib/db/connect";
import { StockAlert } from "@/models/StockAlert";

/** اندازه‌هایی از محصول که کاربر برایشان «خبرم کن» زده است؛ مهمان = خالی. */
export async function getStockAlertVariantIds(
  userId: string | null,
  productId: string,
): Promise<string[]> {
  if (!userId) return [];
  await connectToDatabase();
  const alerts = await StockAlert.find({ user: userId, product: productId })
    .select("variantId")
    .lean();
  return alerts.map((alert) => String(alert.variantId));
}

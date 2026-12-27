import { connectToDatabase } from "@/lib/db/connect";
import { settleExpiredCheckouts } from "@/lib/orders/checkout-order";

const SWEEP_INTERVAL_MS = 60 * 1000;

/**
 * داخل خود برنامه اجرا می‌شود، نه با Cron سرور: کالای رهاشده باید چند دقیقه بعد
 * قابل خرید شود. اجرای هم‌زمان در دو نسخه برنامه بی‌خطر است (تغییرها شرطی‌اند).
 */
export function startCheckoutSweeper(): void {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await connectToDatabase();
      await settleExpiredCheckouts();
    } catch (error) {
      console.error("[checkout] sweep failed:", (error as Error)?.name);
    } finally {
      running = false;
    }
  }, SWEEP_INTERVAL_MS);
  timer.unref();
}

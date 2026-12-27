/** هر دقیقه سفارش‌های سبد که مهلت پرداختشان گذشته آزاد می‌شوند (FIX-043). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startCheckoutSweeper } = await import("@/lib/orders/checkout-sweeper");
  startCheckoutSweeper();
}

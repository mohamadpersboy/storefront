import { SellerPicksManager } from "@/components/seller-picks/seller-picks-manager";

export default function SellerPicksPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold text-foreground">پیشنهاد فروشنده</h1>
        <p className="mt-1 text-sm text-muted">
          محصول‌های این فهرست با همین ترتیب در صفحه اصلی فروشگاه می‌آیند. تغییرها تا حدود یک دقیقه بعد
          در صفحه اصلی دیده می‌شوند.
        </p>
      </div>
      <SellerPicksManager />
    </div>
  );
}

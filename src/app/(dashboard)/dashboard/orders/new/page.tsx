import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { connectToDatabase } from "@/lib/db/connect";
import { getDiscountSettings } from "@/models/DiscountSettings";
import { getShippingRules } from "@/models/ShippingSettings";
import { OrderForm } from "@/components/orders/order-form";

export default async function NewOrderPage() {
  await connectToDatabase();
  const [shippingRules, reward] = await Promise.all([
    getShippingRules(),
    getDiscountSettings(),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/dashboard/orders"
        className="flex w-fit items-center gap-1 text-sm text-muted hover:text-foreground"
      >
        <ChevronRight className="size-4" />
        بازگشت به لیست سفارش‌ها
      </Link>
      <OrderForm
        shippingRules={shippingRules}
        rewardSettings={{
          onlinePaymentRewardEnabled: reward.onlinePaymentRewardEnabled,
          onlinePaymentRewardPercentage: reward.onlinePaymentRewardPercentage,
          mixedPaymentRewardEnabled: reward.mixedPaymentRewardEnabled,
          mixedPaymentRewardPercentage: reward.mixedPaymentRewardPercentage,
        }}
      />
    </div>
  );
}

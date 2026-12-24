import { ShippingSettingsForm } from "@/components/settings/shipping-settings-form";

export default function ShippingSettingsPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold text-foreground">ارسال</h1>
        <p className="mt-1 text-sm text-muted">
          ارسال رایگان و مبلغ ثابت پیش‌کرایه؛ هر دو در سبد خرید و سفارش اعمال می‌شوند
        </p>
      </div>
      <ShippingSettingsForm />
    </div>
  );
}

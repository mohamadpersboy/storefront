import { ProvincesCitiesManager } from "@/components/settings/provinces-cities-manager";

export default function ProvincesCitiesPage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold text-foreground">استان‌ها و شهرها</h1>
        <p className="mt-1 text-sm text-muted">
          استان‌ها ثابت هستند؛ شهرها را اضافه، ویرایش یا غیرفعال کنید. این فهرست در فرم‌های آدرس نمایش داده می‌شود.
        </p>
      </div>
      <ProvincesCitiesManager />
    </div>
  );
}

import { ManualReviewList } from "@/components/reconciliation/manual-review-list";
import { getCurrentUser } from "@/lib/auth/current-user";
import { PERMISSIONS, roleHasPermission } from "@/lib/constants/rbac";

export default async function ManualReviewPage() {
  const user = await getCurrentUser();
  const allowed = user
    ? roleHasPermission(user.role, PERMISSIONS.PAYMENTS_READ) && roleHasPermission(user.role, PERMISSIONS.WALLET_MANAGE)
    : false;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold text-foreground">نیازمند بررسی دستی</h1>
        <p className="mt-1 text-sm text-muted">
          پرداخت‌ها و شارژهای کیف پول که سیستم نتوانسته خودکار تکلیفشان را روشن کند. این صفحه فقط نمایش است؛
          هیچ اقدام مالی یا تغییر وضعیتی از اینجا انجام نمی‌شود. بررسی با درگاه و اقدام لازم خارج از این صفحه انجام شود.
        </p>
      </div>
      {allowed ? <ManualReviewList /> : <p className="text-sm text-danger">شما به این بخش دسترسی ندارید.</p>}
    </div>
  );
}

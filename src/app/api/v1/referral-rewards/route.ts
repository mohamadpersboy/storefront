import type { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/connect";
import { requireApiUser } from "@/lib/auth/api-guard";
import { PERMISSIONS } from "@/lib/constants/rbac";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { formatNumber, formatToman } from "@/lib/utils/format";
import { logActivity } from "@/lib/audit/log-activity";
import { payPeriodRewards } from "@/lib/referrals/pay-rewards";
import { getRewardOverview } from "@/lib/referrals/rewards";
import { payReferralRewardsSchema } from "@/lib/validations/referral-rewards";

export async function GET(request: NextRequest) {
  const guard = await requireApiUser(PERMISSIONS.WALLET_MANAGE);
  if (guard.response) return guard.response;

  await connectToDatabase();
  const period = request.nextUrl.searchParams.get("period") ?? undefined;
  return apiSuccess(await getRewardOverview(new Date(), period));
}

/** واریز پاداش یک دوره به کیف پول‌ها؛ فقط با تأیید مدیر. */
export async function POST(request: NextRequest) {
  const guard = await requireApiUser(PERMISSIONS.WALLET_MANAGE);
  if (guard.response) return guard.response;
  const { user: actor } = guard;

  const parsed = payReferralRewardsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  const result = await payPeriodRewards({
    periodKey: parsed.data.period,
    expectedTotal: parsed.data.expectedTotal,
    actorId: actor.id,
  });

  switch (result.kind) {
    case "unknown_period":
      return apiError("این دوره پیدا نشد", { status: 404 });
    case "not_payable":
      return apiError("زمان پرداخت این دوره هنوز نرسیده است", { status: 409 });
    case "nothing_to_pay":
      return apiError("پاداش پرداخت‌نشده‌ای در این دوره نیست", { status: 409 });
    case "total_changed":
      return apiError(
        `جمع پاداش عوض شده و حالا ${formatToman(result.total)} است. صفحه تازه شد؛ دوباره بررسی و تأیید کنید.`,
        { status: 409 },
      );
  }

  if (result.paidCount > 0) {
    await logActivity({
      actor,
      action: "referral_rewards.paid",
      targetType: "ReferralPayout",
      description: `پاداش دعوت دوستان دوره ${result.period.label} به ${formatNumber(result.paidCount)} نفر واریز شد (${formatToman(result.paidTotal)})`,
    });
  }
  if (result.failedCount > 0) {
    return apiError(
      `واریز ${formatNumber(result.failedCount)} نفر ناموفق بود و ${formatNumber(result.paidCount)} نفر انجام شد. دوباره تأیید کنید؛ فقط جامانده‌ها واریز می‌شوند.`,
      { status: 503 },
    );
  }
  return apiSuccess(
    { paidCount: result.paidCount, paidTotal: result.paidTotal },
    { message: `${formatToman(result.paidTotal)} به کیف پول ${formatNumber(result.paidCount)} نفر واریز شد` },
  );
}

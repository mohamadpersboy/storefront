import { connectToDatabase } from "@/lib/db/connect";
import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { createWithdrawalRequestSchema } from "@/lib/validations/wallet";
import { WithdrawalRequest } from "@/models/WithdrawalRequest";
import { CustomerBankAccount } from "@/models/CustomerBankAccount";
import { WalletAdjustmentError } from "@/lib/wallet/wallet-service";
import { createWithdrawal } from "@/lib/wallet/create-withdrawal";

/**
 * ثبت درخواست برداشت (بند «درخواست تسویه و واریز به کارت/شبا»).
 * مبلغ همین‌جا (نه لحظه تأیید ادمین) از موجودی کسر می‌شود — با همان
 * `adjustWalletBalance` Atomic — تا کاربر نتواند با چند درخواست
 * هم‌زمان بیشتر از موجودی واقعی‌اش درخواست بدهد. اگر ادمین بعداً رد
 * کند، مبلغ برمی‌گردد (`review` route).
 *
 * **مقصد واریز از کاربر گرفته نمی‌شود.** طبق درخواست صریح کارفرما،
 * تنها مقصد مجاز همان «اطلاعات بانکی» ذخیره‌شده کاربر
 * (`CustomerBankAccount`) است — نه یک Input آزاد در همین فرم. اگر
 * کاربر چنین رکوردی نداشته باشد، پیش از هرگونه کسر از کیف پول با
 * پیام روشن رد می‌شود.
 */
export async function POST(request: Request) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  const json = await request.json().catch(() => null);
  const parsed = createWithdrawalRequestSchema.safeParse(json);
  if (!parsed.success) {
    const errors = parsed.error.flatten().fieldErrors;
    return apiError(errors.amount?.[0] ?? "اطلاعات ارسالی معتبر نیست", { status: 422, errors });
  }

  await connectToDatabase();

  const bankAccount = await CustomerBankAccount.findOne({ user: guard.user.id }).lean();
  if (!bankAccount) {
    return apiError("ابتدا اطلاعات بانکی خود را ثبت کنید", { status: 422 });
  }

  try {
    const withdrawal = await createWithdrawal({
      userId: guard.user.id,
      amount: parsed.data.amount,
      destination: {
        ownerName: bankAccount.ownerName,
        cardNumber: bankAccount.cardNumber,
        iban: bankAccount.iban,
      },
    });
    return apiSuccess(
      { id: withdrawal.id, amount: withdrawal.amount, status: withdrawal.status },
      { status: 201, message: "درخواست برداشت ثبت شد و در انتظار بررسی است" },
    );
  } catch (error) {
    if (error instanceof WalletAdjustmentError) {
      return apiError(error.message, { status: 422 });
    }
    console.error("[withdrawal/create] failed:", (error as Error)?.name);
    return apiError("ثبت درخواست برداشت ناموفق بود؛ موجودی کیف پول را بررسی کنید و دوباره تلاش کنید", { status: 500 });
  }
}

export async function GET() {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  await connectToDatabase();
  const withdrawals = await WithdrawalRequest.find({ user: guard.user.id })
    .sort({ createdAt: -1 })
    .lean();

  return apiSuccess(
    withdrawals.map((w) => ({
      id: String(w._id),
      amount: w.amount,
      destination: w.destination,
      status: w.status,
      reviewNote: w.reviewNote,
      createdAt: w.createdAt,
    })),
  );
}

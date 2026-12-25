import { connectToDatabase } from "@/lib/db/connect";
import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { completeSignupSchema } from "@/lib/validations/account";
import { completeSignup } from "@/lib/account/complete-signup";
import { User } from "@/models/User";

/** مرحلهٔ خوش‌آمد: نام و کد دعوت کاربری که همین حالا ثبت‌نام کرده است. */
export async function POST(request: Request) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  const parsed = completeSignupSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  const user = await User.findById(guard.user.id);
  if (!user) return apiError("کاربر یافت نشد", { status: 404 });

  const result = await completeSignup(user, parsed.data);
  if (!result.ok) {
    return apiError(result.message, {
      status: result.status,
      ...(result.field ? { errors: { [result.field]: [result.message] } } : {}),
    });
  }
  return apiSuccess({ fullName: user.fullName ?? null }, { message: "خوش آمدید" });
}

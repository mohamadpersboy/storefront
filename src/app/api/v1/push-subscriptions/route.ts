import { requireAuthenticatedUser } from "@/lib/auth/api-guard";
import { connectToDatabase } from "@/lib/db/connect";
import { getPushPublicKey } from "@/lib/notifications/push";
import { apiError, apiSuccess } from "@/lib/utils/api-response";
import { pushSubscriptionSchema, pushUnsubscribeSchema } from "@/lib/validations/push-subscriptions";
import { PushSubscription } from "@/models/PushSubscription";

/** بیشتر از این تعداد، قدیمی‌ترین دستگاه‌ها کنار می‌روند. */
const MAX_DEVICES_PER_USER = 10;

/** کلید عمومی برای ساخت اشتراک در مرورگر؛ `null` یعنی پوش روی سرور خاموش است. */
export async function GET() {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;
  return apiSuccess({ publicKey: getPushPublicKey() });
}

/** ثبت همین دستگاه برای کاربر فعلی؛ اگر قبلاً مال کاربر دیگری بوده، جابه‌جا می‌شود. */
export async function POST(request: Request) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;
  if (!getPushPublicKey()) return apiError("اعلان گوشی فعال نیست", { status: 503 });

  const parsed = pushSubscriptionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("اطلاعات ارسالی معتبر نیست", {
      status: 422,
      errors: parsed.error.flatten().fieldErrors,
    });
  }

  await connectToDatabase();
  const user = guard.user.id;
  const { endpoint, keys } = parsed.data;
  await PushSubscription.updateOne({ endpoint }, { $set: { user, keys } }, { upsert: true });

  const extra = await PushSubscription.find({ user })
    .sort({ updatedAt: -1 })
    .skip(MAX_DEVICES_PER_USER)
    .select("_id")
    .lean();
  if (extra.length > 0) {
    await PushSubscription.deleteMany({ _id: { $in: extra.map((d) => d._id) } });
  }
  return apiSuccess({ subscribed: true }, { message: "اعلان روی این دستگاه روشن شد" });
}

/** خاموش کردن اعلان همین دستگاه. */
export async function DELETE(request: Request) {
  const guard = await requireAuthenticatedUser();
  if (guard.response) return guard.response;

  const parsed = pushUnsubscribeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("اطلاعات ارسالی معتبر نیست", { status: 422 });

  await connectToDatabase();
  await PushSubscription.deleteOne({ endpoint: parsed.data.endpoint, user: guard.user.id });
  return apiSuccess({ subscribed: false }, { message: "اعلان روی این دستگاه خاموش شد" });
}

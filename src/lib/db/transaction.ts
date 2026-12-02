import mongoose, { type ClientSession } from "mongoose";

/**
 * خطای «این Deployment از Transaction پشتیبانی نمی‌کند» (Mongo Standalone).
 * فقط همین پیام مشخص؛ `code === 20` (IllegalOperation) به‌تنهایی کافی نیست چون سرور
 * همان کد را برای دلایل دیگر هم می‌دهد (Phase 6: روی Replica Set هرگز نباید به حالت
 * بدون Session برگردیم). روی Atlas / Replica Set این خطا رخ نمی‌دهد.
 */
function isStandaloneUnsupportedError(error: unknown): boolean {
  const e = error as { message?: string } | null;
  if (!e) return false;
  return /Transaction numbers are only allowed on a replica set member or mongos/i.test(e.message ?? "");
}

/** Production: با `REQUIRE_MONGO_TRANSACTIONS=1` هیچ Fallback بدون Transaction مجاز نیست. */
function transactionsRequired(): boolean {
  return process.env.REQUIRE_MONGO_TRANSACTIONS === "1";
}

/**
 * آیا اتصال فعلی واقعاً به Replica Set (یا mongos) است؟ اگر نتوان تشخیص داد، «بله» فرض
 * می‌شود (Fail-closed: خطا بالا می‌رود، به حالت بدون Transaction برنمی‌گردیم).
 */
async function isReplicaSetTopology(): Promise<boolean> {
  try {
    const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
    return Boolean(hello.setName) || hello.msg === "isdbgrid";
  } catch {
    return true;
  }
}

/**
 * عملیات را در یک Transaction اجرا می‌کند (همه یا هیچ).
 *
 * Fallback بدون Session فقط در این حالت: Deployment واقعاً Standalone است (پیام مشخص
 * سرور + Topology بدون Replica Set) و `REQUIRE_MONGO_TRANSACTIONS=1` تنظیم نشده (Dev/Test).
 * در همه حالت‌های دیگر، شکست Transaction = Rollback کامل و بالا رفتن خطا؛ تابع هرگز
 * دوباره بدون Session اجرا نمی‌شود. خطای پشتیبانی Standalone قبل از هر نوشتن رخ می‌دهد،
 * پس اجرای دوباره در آن حالت اثر دوگانه نمی‌سازد.
 */
export async function runInTransaction<T>(
  fn: (session: ClientSession | null) => Promise<T>,
): Promise<T> {
  let session: ClientSession | null = null;
  try {
    session = await mongoose.startSession();
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (error) {
    if (!transactionsRequired() && isStandaloneUnsupportedError(error) && !(await isReplicaSetTopology())) {
      return fn(null);
    }
    throw error;
  } finally {
    if (session) await session.endSession();
  }
}

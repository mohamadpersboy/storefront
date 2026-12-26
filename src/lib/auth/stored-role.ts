import { connectToDatabase } from "@/lib/db/connect";
import type { Role } from "@/lib/constants/rbac";
import { User } from "@/models/User";

/**
 * نقش فعلی کاربر در دیتابیس، نه نقشی که هنگام ورود داخل کوکی نوشته
 * شده است. کاربر حذف‌شده، غیرفعال یا ناموجود `null` می‌گیرد.
 */
export async function getStoredRole(userId: string): Promise<Role | null> {
  await connectToDatabase();
  const user = await User.findById(userId).select("role isActive").lean();

  return user?.isActive ? user.role : null;
}

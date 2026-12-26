import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { getStoredRole } from "@/lib/auth/stored-role";
import { connectToDatabase } from "@/lib/db/connect";
import { User } from "@/models/User";

const ids: mongoose.Types.ObjectId[] = [];
let phone = Date.now() % 1_000_000_000;

async function makeUser(patch: Record<string, unknown>) {
  const user = await User.create({ phoneNumber: `role-${phone++}`, ...patch });
  ids.push(user._id);
  return String(user._id);
}

beforeAll(async () => {
  await connectToDatabase();
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await User.collection.deleteMany({ _id: { $in: ids } });
    await mongoose.disconnect();
  }
});

describe("getStoredRole", () => {
  it("نقش تازه را بعد از ارتقا برمی‌گرداند", async () => {
    const id = await makeUser({ role: "customer" });
    expect(await getStoredRole(id)).toBe("customer");

    await User.updateOne({ _id: id }, { role: "staff" });
    expect(await getStoredRole(id)).toBe("staff");
  });

  it("کاربر غیرفعال، حذف‌شده یا ناموجود نقشی ندارد", async () => {
    const inactive = await makeUser({ role: "admin", isActive: false });
    const deleted = await makeUser({ role: "admin", deletedAt: new Date() });
    const missing = String(new mongoose.Types.ObjectId());

    expect(await getStoredRole(inactive)).toBeNull();
    expect(await getStoredRole(deleted)).toBeNull();
    expect(await getStoredRole(missing)).toBeNull();
  });
});

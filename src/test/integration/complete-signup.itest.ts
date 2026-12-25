import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { completeSignup, SIGNUP_WINDOW_MS } from "@/lib/account/complete-signup";
import { connectToDatabase } from "@/lib/db/connect";
import { attachReferrerOnSignup } from "@/lib/referrals/attach-referrer-on-signup";
import { Notification } from "@/models/Notification";
import { Referral } from "@/models/Referral";
import { ReferralSettings, getReferralSettings } from "@/models/ReferralSettings";
import { User } from "@/models/User";

const users: mongoose.Types.ObjectId[] = [];
let original: { enabled: boolean; maxReferralsPerUser: number | null };
let referrer: Awaited<ReturnType<typeof makeUser>>;
let code = "";

async function makeUser(patch: Record<string, unknown> = {}) {
  const user = await User.create({
    phoneNumber: `0998${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`,
    role: "customer",
    ...patch,
  });
  users.push(user._id);
  return user;
}

const configure = (patch: Record<string, unknown>) => ReferralSettings.updateOne({}, { $set: patch });
const notices = () => Notification.find({ user: referrer._id, type: "referral" }).lean();

beforeAll(async () => {
  await connectToDatabase();
  const s = await getReferralSettings();
  original = { enabled: s.enabled, maxReferralsPerUser: s.maxReferralsPerUser };
});
beforeEach(async () => {
  await configure({ enabled: true, maxReferralsPerUser: null });
  code = `Z${Math.random().toString(36).slice(2, 9).toUpperCase()}`;
  referrer = await makeUser({ fullName: "معرف", referralCode: code });
});
afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await configure(original);
    await Referral.deleteMany({ referrer: { $in: users } });
    await Notification.deleteMany({ user: { $in: users } });
    await User.deleteMany({ _id: { $in: users } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: مرحلهٔ خوش‌آمد و کد دعوت (FIX-017، FIX-018)", () => {
  it("کد دستی ثبت می‌شود و دعوت‌کننده نام و شمارهٔ پوشیده را می‌بیند", async () => {
    const friend = await makeUser({ phoneNumber: "09981114321" });
    expect(await completeSignup(friend, { fullName: "علی رضایی", referralCode: code.toLowerCase() })).toEqual({ ok: true });

    const saved = await User.findById(friend._id).lean();
    expect([saved?.fullName, String(saved?.referredBy)]).toEqual(["علی رضایی", String(referrer._id)]);
    const [notice] = await notices();
    expect(notice.content).toContain("علی رضایی با شماره \u2066۰۹۹۸***۴۳۲۱\u2069");
    expect(notice.content).not.toContain("۰۹۹۸۱۱۱");
  });

  it("کد لینک موقع ساخت حساب ثبت می‌شود و نام بعداً به همان اعلان اضافه می‌شود", async () => {
    const friend = await makeUser();
    expect(await attachReferrerOnSignup(friend, code)).toBe("attached");
    expect((await notices())[0].content).toContain("کاربری با شماره");

    expect(await completeSignup(friend, { fullName: "سارا" })).toEqual({ ok: true });
    const after = await notices();
    expect(after).toHaveLength(1);
    expect(after[0].content).toContain("سارا با شماره");
  });

  it("کد غلط یا کد خودش رد می‌شود و هیچ چیزی ذخیره نمی‌شود", async () => {
    const friend = await makeUser();
    const result = await completeSignup(friend, { fullName: "رضا", referralCode: "NOPE99" });
    expect(result).toMatchObject({ ok: false, status: 422, field: "referralCode" });
    expect((await User.findById(friend._id).lean())?.fullName).toBeUndefined();
    expect(await attachReferrerOnSignup(referrer, code)).toBe("invalid");
  });

  it("کاربر قدیمی و مدیر نمی‌توانند کد وارد کنند", async () => {
    const friend = await makeUser();
    const late = new Date(friend.createdAt.getTime() + SIGNUP_WINDOW_MS + 1);
    expect(await completeSignup(friend, { referralCode: code }, late)).toMatchObject({ ok: false, status: 409 });
    const admin = await makeUser({ role: "admin" });
    expect(await completeSignup(admin, { referralCode: code })).toMatchObject({ ok: false, status: 409 });
  });

  it("سیستم خاموش و سقف پر رد می‌شود", async () => {
    await configure({ maxReferralsPerUser: 1 });
    expect(await attachReferrerOnSignup(await makeUser(), code)).toBe("attached");
    expect(await attachReferrerOnSignup(await makeUser(), code)).toBe("full");
    await configure({ enabled: false });
    expect(await attachReferrerOnSignup(await makeUser(), code)).toBe("disabled");
  });

  it("دو ثبت هم‌زمان فقط یک معرف و یک اعلان می‌سازد", async () => {
    const friend = await makeUser();
    const copies = await Promise.all([User.findById(friend._id), User.findById(friend._id)]);
    const results = await Promise.all(copies.map((u) => attachReferrerOnSignup(u!, code)));
    expect(results.sort()).toEqual(["already", "attached"]);
    expect(await notices()).toHaveLength(1);
  });
});

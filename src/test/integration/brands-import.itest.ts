import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import { DELETE, PATCH } from "@/app/api/v1/brands/[id]/route";
import { POST as IMPORT } from "@/app/api/v1/brands/import/route";
import { GET } from "@/app/api/v1/brands/route";
import { connectToDatabase } from "@/lib/db/connect";
import { ActivityLog } from "@/models/ActivityLog";
import { Brand } from "@/models/Brand";
import { Product } from "@/models/Product";
import { User } from "@/models/User";

/** FIX-031 و FIX-032 روی MongoDB واقعی. */
const users: mongoose.Types.ObjectId[] = [];
let admin: unknown;
let staff: unknown;

async function upload(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("s");
  [["نام برند", "اسلاگ", "وضعیت", "نمایش در صفحه اصلی"], ...rows].forEach((r) => ws.addRow(r));
  return uploadBytes(new Uint8Array(await wb.xlsx.writeBuffer()));
}
async function uploadBytes(bytes: Uint8Array<ArrayBuffer>) {
  const form = new FormData();
  form.append("file", new File([bytes], "brands.xlsx"));
  const res = await IMPORT(new Request("http://localhost/api", { method: "POST", body: form }));
  return { status: res.status, body: await res.json() };
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const patch = (id: string, body: unknown) =>
  PATCH(new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify(body) }), params(id));
const remove = (id: string) => DELETE(new Request("http://localhost/api"), params(id));
const list = async () => (await (await GET()).json()).data as { id: string; name: string }[];

beforeAll(async () => {
  await connectToDatabase();
  await Brand.init();
  const suffix = String(Date.now()).slice(-6);
  const created = await User.create([
    { phoneNumber: `09943${suffix}`, role: "admin" },
    { phoneNumber: `09944${suffix}`, role: "staff" },
  ]);
  users.push(...created.map((user) => user._id));
  [admin, staff] = created;
});

beforeEach(async () => {
  session.user = admin;
  await Brand.deleteMany({});
});

afterAll(async () => {
  await Brand.deleteMany({});
  await ActivityLog.deleteMany({ actor: { $in: users } });
  await User.deleteMany({ _id: { $in: users } });
  await mongoose.disconnect();
});

describe("brands import (FIX-031)", () => {
  it("adds brands in file order after the current ones and reports rejected rows", async () => {
    await Brand.create({ name: "قدیمی", slug: "old", sortOrder: 7 });
    const { status, body } = await upload([
      ["کاشان", "Kashan", "", "بله"],
      ["بد", "بد"],
      ["یزد", "yazd", "غیرفعال"],
    ]);
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ added: 2, existing: [] });
    expect(body.data.rejectedRows).toHaveLength(1);
    expect(await list()).toMatchObject([
      { slug: "old" },
      { name: "کاشان", slug: "kashan", isActive: true, showOnHomepage: true, sortOrder: 8, imageUrl: null },
      { name: "یزد", slug: "yazd", isActive: false, showOnHomepage: false, sortOrder: 9 },
    ]);
  });

  it("never changes a brand that already has the same name or slug", async () => {
    await upload([["کاشان", "kashan"]]);
    const [{ id }] = await list();
    await patch(id, { isActive: false });

    const { body } = await upload([["كاشان", "other"], ["نام دیگر", "kashan"], ["یزد", "yazd"]]);
    expect(body.data).toMatchObject({ added: 1, existing: ["کاشان", "نام دیگر"] });
    expect(await Brand.findById(id).lean()).toMatchObject({ name: "کاشان", slug: "kashan", isActive: false });
    expect(await Brand.countDocuments()).toBe(2);
  });

  it("concurrent uploads of the same file create each brand once", async () => {
    const file = [["کاشان", "kashan"], ["یزد", "yazd"]];
    const results = await Promise.all([upload(file), upload(file), upload(file)]);
    expect(results.every((r) => r.status === 200 || r.status === 409)).toBe(true);
    expect(await Brand.countDocuments()).toBe(2);
  });

  it("rejects a non-Excel file and staff users without writing", async () => {
    expect((await uploadBytes(new TextEncoder().encode("nope"))).status).toBe(422);
    session.user = staff;
    expect((await upload([["کاشان", "kashan"]])).status).toBe(403);
    expect(await Brand.countDocuments()).toBe(0);
  });

  it("a partial edit keeps status, homepage flag and order", async () => {
    const brand = await Brand.create({
      name: "کاشان", slug: "kashan", isActive: false, showOnHomepage: true, sortOrder: 5,
    });
    expect((await patch(brand.id, { name: "کاشان نو" })).status).toBe(200);
    expect(await Brand.findById(brand.id).lean()).toMatchObject({
      name: "کاشان نو", isActive: false, showOnHomepage: true, sortOrder: 5,
    });
  });
});

describe("brand delete (FIX-032)", () => {
  it("removes the brand, keeps its products without a brand and logs it", async () => {
    const [brand, other] = await Brand.create([
      { name: "کاشان", slug: "kashan" },
      { name: "یزد", slug: "yazd" },
    ]);
    const { insertedIds } = await Product.collection.insertMany([
      { title: "a", slug: `brand-del-a-${brand.id}`, brand: brand._id } as never,
      { title: "b", slug: `brand-del-b-${brand.id}`, brand: other._id } as never,
    ]);
    try {
      session.user = staff;
      expect((await remove(brand.id)).status).toBe(403);
      session.user = admin;
      const res = await remove(brand.id);
      expect(res.status).toBe(200);
      expect((await res.json()).data.affectedProducts).toBe(1);
      expect((await list()).map((b) => b.name)).toEqual(["یزد"]);
      const products = await Product.collection
        .find({ _id: { $in: Object.values(insertedIds) } }).sort({ title: 1 }).toArray();
      expect(products.map((p) => p.brand)).toEqual([null, other._id]);
      expect(await ActivityLog.countDocuments({ action: "brand.deleted", targetId: brand.id })).toBe(1);
      expect((await remove(brand.id)).status).toBe(404);
    } finally {
      await Product.collection.deleteMany({ _id: { $in: Object.values(insertedIds) } });
    }
  });
});

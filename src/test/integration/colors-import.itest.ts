import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => session.user }));

import { DELETE, PATCH } from "@/app/api/v1/colors/[id]/route";
import { POST as IMPORT } from "@/app/api/v1/colors/import/route";
import { GET } from "@/app/api/v1/colors/route";
import { connectToDatabase } from "@/lib/db/connect";
import { ActivityLog } from "@/models/ActivityLog";
import { Color } from "@/models/Color";
import { User } from "@/models/User";

/** FIX-029 روی MongoDB واقعی. */
const users: mongoose.Types.ObjectId[] = [];
let admin: unknown;
let staff: unknown;

async function upload(rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("s");
  [["نام رنگ", "کد رنگ"], ...rows].forEach((r) => ws.addRow(r));
  return uploadBytes(new Uint8Array(await wb.xlsx.writeBuffer()));
}
async function uploadBytes(bytes: Uint8Array<ArrayBuffer>) {
  const form = new FormData();
  form.append("file", new File([bytes], "colors.xlsx"));
  const res = await IMPORT(new Request("http://localhost/api", { method: "POST", body: form }));
  return { status: res.status, body: await res.json() };
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const patch = (id: string, body: unknown) =>
  PATCH(new Request("http://localhost/api", { method: "PATCH", body: JSON.stringify(body) }), params(id));
const list = async () => (await (await GET()).json()).data as { id: string; name: string }[];

beforeAll(async () => {
  await connectToDatabase();
  await Color.init();
  const suffix = String(Date.now()).slice(-6);
  const created = await User.create([
    { phoneNumber: `09941${suffix}`, role: "admin" },
    { phoneNumber: `09942${suffix}`, role: "staff" },
  ]);
  users.push(...created.map((user) => user._id));
  [admin, staff] = created;
});

beforeEach(async () => {
  session.user = admin;
  await Color.deleteMany({});
});

afterAll(async () => {
  await Color.deleteMany({});
  await ActivityLog.deleteMany({ actor: { $in: users } });
  await User.deleteMany({ _id: { $in: users } });
  await mongoose.disconnect();
});

describe("colors import", () => {
  it("adds colors in file order, active, and reports rejected rows", async () => {
    const { status, body } = await upload([["لاکی", "#8e1b2b"], ["بد", "x"], ["کرم", "F3E5C8"]]);
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ added: 2, existing: [] });
    expect(body.data.rejectedRows).toHaveLength(1);
    expect(await list()).toMatchObject([
      { name: "لاکی", hexCode: "#8E1B2B", isActive: true },
      { name: "کرم", hexCode: "#F3E5C8", isActive: true },
    ]);
  });

  it("never changes an existing color, even a deactivated or edited one", async () => {
    await upload([["سرمه‌ای", "#1B2A4E"]]);
    const [{ id }] = await list();
    await patch(id, { hexCode: "#101010", isActive: false });

    const { body } = await upload([["سرمه اي", "#1B2A4E"], ["بژ", "#D9C3A0"]]);
    expect(body.data).toMatchObject({
      added: 1,
      existing: [{ name: "سرمه‌ای", currentHexCode: "#101010", fileHexCode: "#1B2A4E" }],
    });
    expect(await Color.findById(id).lean()).toMatchObject({ hexCode: "#101010", isActive: false });
    expect(await Color.countDocuments()).toBe(2);
  });

  it("concurrent uploads of the same file create each color once", async () => {
    const file = [["کرم", "#F3E5C8"], ["بژ", "#D9C3A0"]];
    const results = await Promise.all([upload(file), upload(file), upload(file)]);
    expect(results.every((r) => r.status === 200 || r.status === 409)).toBe(true);
    expect(await Color.countDocuments()).toBe(2);
  });

  it("rejects a non-Excel file and staff users without writing", async () => {
    expect((await uploadBytes(new TextEncoder().encode("nope"))).status).toBe(422);
    session.user = staff;
    expect((await upload([["کرم", "#F3E5C8"]])).status).toBe(403);
    expect(await Color.countDocuments()).toBe(0);
  });
});

describe("imported colors stay editable", () => {
  it("renaming keeps an inactive color inactive and keeps its order", async () => {
    const color = await Color.create({ name: "طوسی", hexCode: "#8C8F94", isActive: false, sortOrder: 5 });
    expect((await patch(color.id, { name: "طوسی تیره" })).status).toBe(200);
    expect(await Color.findById(color.id).lean()).toMatchObject({
      name: "طوسی تیره",
      isActive: false,
      sortOrder: 5,
    });
  });

  it("can be deleted when no product uses it", async () => {
    await upload([["کرم", "#F3E5C8"]]);
    const [{ id }] = await list();
    expect((await DELETE(new Request("http://localhost/api"), params(id))).status).toBe(200);
    expect(await Color.countDocuments()).toBe(0);
  });
});

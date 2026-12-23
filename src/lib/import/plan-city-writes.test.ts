import { describe, expect, it } from "vitest";
import { planCityWrites, type ExistingCity } from "./plan-city-writes";

const existing = (over: Partial<ExistingCity>): ExistingCity => ({
  id: "id1",
  code: "100",
  name: "قم",
  provinceId: "p1",
  isManual: false,
  nameLocked: false,
  ...over,
});
const row = { code: "100", name: "قم جدید", provinceId: "p1" };

describe("planCityWrites", () => {
  it("inserts unknown cities and renames unlocked ones", () => {
    expect(planCityWrites([row], [])).toEqual([{ kind: "insert", ...row }]);
    expect(planCityWrites([row], [existing({})])[0]).toMatchObject({ id: "id1", name: "قم جدید" });
  });

  it("keeps a manually edited name", () => {
    expect(planCityWrites([row], [existing({ nameLocked: true })])[0]).toMatchObject({ name: null });
  });

  it("gives the official code to a manual city with the same name, once", () => {
    const manual = existing({ id: "m1", code: "C-0001", name: "قم\u200cجدید", isManual: true });
    const writes = planCityWrites([row, { ...row, code: "101" }], [manual]);
    expect(writes[0]).toMatchObject({ kind: "update", id: "m1", code: "100" });
    expect(writes[1]).toMatchObject({ kind: "insert", code: "101" });
  });

  it("does not match a manual city of another province", () => {
    const manual = existing({ code: "C-0001", name: "قم جدید", isManual: true, provinceId: "p2" });
    expect(planCityWrites([row], [manual])[0].kind).toBe("insert");
  });
});

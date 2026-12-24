import { describe, expect, it } from "vitest";
import { formatTehranDateTime, getTehranPeriods } from "./tehran-period";

describe("getTehranPeriods (FIX-002)", () => {
  it("مرز روز نیمه‌شب تهران است، نه نیمه‌شب UTC", () => {
    // ۲۰:۲۹ UTC = ۲۳:۵۹ تهران ؛ ۲۰:۳۰ UTC = ۰۰:۰۰ روز بعد
    expect(getTehranPeriods(new Date("2026-12-24T20:29:59.999Z")).todayKey).toBe("2026-12-24");
    expect(getTehranPeriods(new Date("2026-12-24T20:30:00.000Z")).todayKey).toBe("2026-12-25");
  });

  it("ماه، ماه شمسی است: اول دی ۱۴۰۵ = ۲۲ دسامبر ۲۰۲۶", () => {
    const p = getTehranPeriods(new Date("2026-12-24T12:00:00Z"));
    expect(p.monthStart.toISOString()).toBe("2026-12-21T20:30:00.000Z");
    expect(p.monthKeys.size).toBe(30);
    expect(p.monthKeys.has("2026-12-21")).toBe(false);
    expect(p.monthKeys.has("2027-01-20")).toBe(true);
    expect(p.monthKeys.has("2027-01-21")).toBe(false);
  });

  it("نوروز: لحظه اول فروردین وارد ماه و سال تازه می‌شود", () => {
    const p = getTehranPeriods(new Date("2026-03-20T20:30:00Z"));
    expect(p.todayKey).toBe("2026-03-21");
    expect(p.monthStart.toISOString()).toBe("2026-03-20T20:30:00.000Z");
    expect(p.monthKeys.size).toBe(31);
  });

  it("هفت روز اخیر به ترتیب و با امروز تمام می‌شود", () => {
    const p = getTehranPeriods(new Date("2026-12-24T12:00:00Z"));
    expect(p.trendDays.map((d) => d.key)).toEqual([
      "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24",
    ]);
    expect(p.trendDays.at(-1)!.label).toBe("پنجشنبه");
    expect(p.trendStart.toISOString()).toBe("2026-12-17T20:30:00.000Z");
  });

  it("تاریخ نمایشی به وقت تهران است", () => {
    expect(formatTehranDateTime(new Date("2026-12-24T20:35:00Z"))).toBe("۴ دی ۱۴۰۵، ۰۰:۰۵");
  });
});

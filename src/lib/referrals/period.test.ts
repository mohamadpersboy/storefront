import { describe, expect, it } from "vitest";
import { startOfJalaliDay } from "@/lib/dashboard/tehran-period";
import { lastClosedPeriod, periodOf, recentPeriods } from "./period";
import { orderReward, isInRewardWindow, rewardBase } from "./reward-math";

const at = (jy: number, jm: number, jd: number, offsetMs = 0) =>
  new Date(startOfJalaliDay(jy, jm, jd).getTime() + offsetMs);

describe("دوره پاداش", () => {
  it("مرز دوره، نیمه‌شب پایان روز ۲۳ به وقت تهران است", () => {
    expect(periodOf(at(1405, 9, 24, -1)).key).toBe("1405-09");
    expect(periodOf(at(1405, 9, 24)).key).toBe("1405-10");
    // ۲۳ آذر ۱۴۰۵، ساعت ۲۳:۵۹ تهران = ۲۰:۲۹ UTC
    expect(at(1405, 9, 24).toISOString()).toBe("2026-12-14T20:30:00.000Z");
  });

  it("شروع، پایان، روز پرداخت و متن دوره", () => {
    const period = periodOf(at(1405, 9, 10));
    expect(period.start).toEqual(at(1405, 8, 24));
    expect(period.end).toEqual(at(1405, 9, 24));
    expect(period.payableAt).toEqual(at(1405, 10, 1));
    expect(period.label).toBe("۲۴ آبان تا ۲۳ آذر ۱۴۰۵");
  });

  it("گذر از سال و اسفند", () => {
    const farvardin = periodOf(at(1406, 1, 5));
    expect(farvardin.key).toBe("1406-01");
    expect(farvardin.start).toEqual(at(1405, 12, 24));
    expect(farvardin.label).toBe("۲۴ اسفند ۱۴۰۵ تا ۲۳ فروردین ۱۴۰۶");
    expect(periodOf(at(1405, 12, 29)).key).toBe("1406-01");
    expect(periodOf(at(1405, 12, 23)).payableAt).toEqual(at(1406, 1, 1));
  });

  it("دوره‌ها بدون فاصله و هم‌پوشانی پشت سر هم‌اند", () => {
    const list = recentPeriods(at(1406, 2, 1), 14);
    list.slice(1).forEach((older, i) => expect(older.end).toEqual(list[i]!.start));
    expect(lastClosedPeriod(at(1406, 2, 1)).key).toBe(list[1]!.key);
  });
});

describe("مبلغ پاداش", () => {
  it("مبنا مبلغ کالا بعد از تخفیف است", () => {
    expect(rewardBase({ subtotal: 1_000_000, discount: { amount: 200_000 } })).toBe(800_000);
    expect(rewardBase({ subtotal: 1_000_000, discount: null })).toBe(1_000_000);
    expect(rewardBase({ subtotal: 100, discount: { amount: 200 } })).toBe(0);
  });

  it("رو به پایین گرد می‌شود و خطای اعشار ندارد", () => {
    expect(orderReward(999, 1)).toBe(9);
    expect(orderReward(10_000, 0.29)).toBe(29);
    expect(orderReward(100_000, 1.15)).toBe(1150);
  });
});

describe("مدت پاداش", () => {
  it("تا پایان همان روز، چند ماه بعد", () => {
    const invited = at(1405, 3, 10, 3_600_000);
    expect(isInRewardWindow(at(1405, 5, 11, -1), invited, 2)).toBe(true);
    expect(isInRewardWindow(at(1405, 5, 11), invited, 2)).toBe(false);
    expect(isInRewardWindow(at(1450, 1, 1), invited, null)).toBe(true);
  });

  it("روز ۳۱ در ماه کوتاه‌تر، آخر همان ماه است", () => {
    const invited = at(1405, 6, 31);
    expect(isInRewardWindow(at(1405, 8, 1, -1), invited, 1)).toBe(true);
    expect(isInRewardWindow(at(1405, 8, 1), invited, 1)).toBe(false);
  });
});

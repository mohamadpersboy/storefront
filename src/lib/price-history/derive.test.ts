import { describe, expect, it } from "vitest";
import { extendPoints, MAX_POINTS, type OfferWindow } from "./derive";
import { buildPriceChart } from "./view";

const day = (n: number) => new Date(Date.UTC(2026, 11, n, 9));
const variant = { price: 1000, discountPercent: 10, discountAmount: 0 };
const offer = (from: number, to: number, percent: number, isActive = true): OfferWindow => ({
  discountType: "percent",
  discountValue: percent,
  startAt: day(from),
  endAt: day(to),
  isActive,
});
const prices = (points: { price: number }[]) => points.map((p) => p.price);

describe("extendPoints", () => {
  it("بدون تغییر فقط یک نقطه دارد", () => {
    const first = extendPoints([], variant, [], day(1), day(1));
    expect(first).toEqual([{ at: day(1), price: 900 }]);
    expect(extendPoints(first, variant, [], day(1), day(20))).toEqual(first);
  });

  it("شروع و پایان شگفت‌انگیز را در زمان واقعی خودش ثبت می‌کند", () => {
    const points = extendPoints([], variant, [offer(5, 7, 40)], day(1), day(20));
    expect(prices(points)).toEqual([900, 600, 900]);
    expect(points[1]!.at).toEqual(day(5));
    expect(points[2]!.at.getTime()).toBe(day(7).getTime() + 1);
  });

  it("شگفت‌انگیز خاموش، گران‌تر یا آینده قیمت را عوض نمی‌کند", () => {
    const offers = [offer(5, 7, 40, false), offer(5, 7, 5), offer(25, 27, 50)];
    expect(prices(extendPoints([], variant, offers, day(1), day(20)))).toEqual([900]);
  });

  it("تغییر قیمت از لحظه قطعی شدن گذشته شروع می‌شود", () => {
    const closed = extendPoints([], variant, [], day(1), day(3));
    const points = extendPoints(closed, { ...variant, price: 2000 }, [], day(3), day(9));
    expect(points).toEqual([
      { at: day(1), price: 900 },
      { at: day(3), price: 1800 },
    ]);
  });

  it("دو تغییر در یک لحظه یک نقطه می‌شود و برگشت به قبل نقطه نمی‌گذارد", () => {
    const points = [
      { at: day(1), price: 900 },
      { at: day(3), price: 1800 },
    ];
    expect(extendPoints(points, variant, [], day(3), day(3))).toEqual([points[0]]);
  });

  it("تعداد نقطه‌ها سقف دارد", () => {
    const many = Array.from({ length: MAX_POINTS }, (_, i) => ({ at: new Date(i), price: i }));
    expect(extendPoints(many, variant, [], day(1), day(1))).toHaveLength(MAX_POINTS);
  });
});

describe("buildPriceChart", () => {
  it("بدون نقطه هیچ عددی نمی‌سازد", () => {
    expect(buildPriceChart([], day(1))).toBeNull();
  });

  it("روز اول یک خط صاف با تاریخ امروز به وقت تهران است", () => {
    // ۲۲:۰۰ UTC در تهران روز بعد است.
    const late = new Date(Date.UTC(2026, 11, 25, 22));
    const chart = buildPriceChart([{ at: late, price: 900 }], late)!;
    expect(chart).toMatchObject({ startsToday: true, startDate: "۵ دی" });
    expect(chart.points).toEqual([{ x: 0, y: 50, price: 900, date: "۵ دی", time: "۰۱:۳۰" }]);
  });

  it("نقطه‌ها را به نسبت زمان و قیمت می‌چیند", () => {
    const chart = buildPriceChart(
      [
        { at: day(1), price: 1000 },
        { at: day(6), price: 500 },
        { at: day(11), price: 750 },
      ],
      day(21),
    )!;
    expect(chart.points.map((p) => [p.x, p.y])).toEqual([[0, 0], [25, 100], [50, 50]]);
    expect(chart.startsToday).toBe(false);
  });
});

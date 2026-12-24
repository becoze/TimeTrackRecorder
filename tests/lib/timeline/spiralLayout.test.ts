import { describe, expect, test } from "vitest";
import {
  dayHelixOriginY, dayIndexFromIso, daySpiralMetrics, dayWindowSpanPx,
  isoFromDayIndex, monthExpandPushY, monthIndexFromIso, seedDayIndexForMonth,
  spiralDragDelta, spiralMetrics, spiralWheelDelta, visibleDayCards,
  visibleSpiralCards, yearChromeLayout,
} from "../../../src/lib/timeline/spiralLayout";

const december = monthIndexFromIso("2023-12-31");
const leapDay = "2024-02-29";
const february = monthIndexFromIso(leapDay);

describe("month spiral", () => {
  test("the nearest card comes to the front as a drag crosses New Year", () => {
    const before = visibleSpiralCards(december + 0.49);
    const after = visibleSpiralCards(december + 0.51);
    expect(before[before.length - 1]).toMatchObject({ year: 2023, mm: "12", name: "December" });
    expect(after[after.length - 1]).toMatchObject({ year: 2024, mm: "01", name: "January" });
    expect(after[after.length - 1].monthIndex).toBe(monthIndexFromIso("2024-01-01"));
  });

  test.each([320, 800, 1600])("at height %i the spiral fills the middle 80%% and recedes on both sides", height => {
    const cards = visibleSpiralCards(december, undefined, spiralMetrics(height));
    expect(cards).toHaveLength(11);
    const focus = cards[cards.length - 1].style;
    expect(focus.y).toBe(0);
    const byMonth = cards.sort((a, b) => a.monthIndex - b.monthIndex);
    for (const direction of [-1, 1]) {
      expect(byMonth[5 + direction * 5].style.y).toBeCloseTo(direction * height * 0.4);
      const next = byMonth[5 + direction].style;
      expect(next.x * direction).toBeLessThan(0);
      expect(next.z).toBeLessThan(focus.z);
      expect(next.scale).toBeLessThan(focus.scale);
      expect(next.opacity).toBeLessThan(focus.opacity);
    }
  });

  test("the divider moves with the cards and clears both edges of the rotated years", () => {
    const height = 800;
    const { labels, dividers } = yearChromeLayout(december + 0.25, height, {
      slotPx: 64, glyphHalfPx: 50, gapPx: 24,
    });
    expect(dividers).toEqual([{ afterYear: 2023, topPercent: 52 }]);
    expect(labels.map(label => label.year)).toEqual([2023, 2024]);
    const [above, below] = labels.map(label => label.topPercent * height / 100);
    const divider = height * dividers[0].topPercent / 100;
    expect(divider - (above + 50)).toBeCloseTo(24);
    expect((below - 50) - divider).toBeCloseTo(24);
  });

  test("a short window keeps the current year centred when the previous label falls outside", () => {
    const june = monthIndexFromIso("2024-06-01");
    const { labels } = yearChromeLayout(june, 320, { slotPx: spiralMetrics(320).slotY });
    expect(labels).toMatchObject([{ year: 2024, topPercent: 50 }]);
    expect(spiralMetrics(0)).toEqual(spiralMetrics(320));
  });
});

describe("opening and browsing days", () => {
  test("opening the anchor month keeps its date, another month starts on the first", () => {
    expect(isoFromDayIndex(seedDayIndexForMonth(february, leapDay))).toBe(leapDay);
    expect(isoFromDayIndex(seedDayIndexForMonth(december, leapDay))).toBe("2023-12-01");
  });

  test.each([
    ["2023-12-31", "2024-01-01"],
    ["2024-02-28", leapDay],
    [leapDay, "2024-03-01"],
    ["2025-02-28", "2025-03-01"],
    ["2024-10-06", "2024-10-07"], // Sydney's 23-hour day
  ])("one local day after %s is %s", (from, to) => {
    const start = dayIndexFromIso(from);
    expect(dayIndexFromIso(to)).toBe(start + 1);
    expect(isoFromDayIndex(start + 0.49)).toBe(from);
    expect(isoFromDayIndex(start + 0.51)).toBe(to);
  });

  test("opening seven days makes space below February without moving earlier months", () => {
    const day = dayIndexFromIso(leapDay);
    const metrics = daySpiralMetrics(spiralMetrics(800));
    const span = dayWindowSpanPx(metrics);
    expect(visibleDayCards(day, undefined, metrics, { expandT: 0 })).toEqual([]);
    expect(monthExpandPushY(february + 1, february, 0, span)).toBe(0);
    expect(monthExpandPushY(february + 1, february, 0.5, span)).toBeCloseTo(span / 2);
    expect(monthExpandPushY(february - 1, february, 1, span)).toBe(0);
    expect(monthExpandPushY(february, february, 1, span)).toBe(0);

    const originY = dayHelixOriginY(1, metrics.slotY);
    const days = visibleDayCards(day, undefined, metrics, { originY });
    expect(days[days.length - 1]).toMatchObject({ iso: leapDay, style: { y: originY, opacity: 1 } });
    days.sort((a, b) => a.dayIndex - b.dayIndex);
    expect(days.map(d => d.label)).toEqual(["26", "27", "28", "29", "01", "02", "03"]);
    expect(days[4].monthIndex).toBe(february + 1);
    expect(days[0].style.y).toBeGreaterThan(39); // Half the height of the month card.
    expect(days[6].style.y).toBeLessThan(monthExpandPushY(february + 1, february, 1, span));
    expect(days[6].style.opacity).toBeLessThan(days[4].style.opacity);
  });
});

test("dragging up and right advances the spiral, wheeling down goes back one slot at either scale", () => {
  const month = spiralMetrics(800);
  for (const { slotY } of [month, daySpiralMetrics(month)]) {
    expect(spiralDragDelta(slotY / 2, -slotY / 2, slotY)).toBe(1);
    expect(spiralDragDelta(-slotY / 2, slotY / 2, slotY)).toBe(-1);
    expect(spiralDragDelta(slotY, slotY, slotY)).toBe(0);
    expect(spiralWheelDelta(slotY, slotY)).toBe(-1);
    expect(spiralWheelDelta(-slotY / 2, slotY)).toBe(0.5);
  }
});

// Day rail slots (V3.3 T42): the only data difference between Home's rail and the sandbox's.
import { describe, expect, test } from "vitest";
import { dateRailSlots, dayRailSlots, elapsedRailFraction, RAIL_RADIUS, railMonth, railTimeOffset } from "../../../src/lib/timeline/railSlots";

describe("rail slots", () => {
  test("Home: seven two-digit dates, the month under every 1st and each day's stamp month", () => {
    const slots = dateRailSlots("2026-09-29");
    expect(slots).toHaveLength(RAIL_RADIUS * 2 + 1);
    expect(slots.map((s) => [s.key, s.offset, s.label, s.sub, s.stamp])).toEqual([
      ["2026-09-26", -3, "26", null, "Sep"],
      ["2026-09-27", -2, "27", null, "Sep"],
      ["2026-09-28", -1, "28", null, "Sep"],
      ["2026-09-29", 0, "29", null, "Sep"], // the focus's month is its stamp, above
      ["2026-09-30", 1, "30", null, "Sep"],
      ["2026-10-01", 2, "01", "Oct", "Oct"],
      ["2026-10-02", 3, "02", null, "Oct"],
    ]);
    expect(slots[3]).toMatchObject({ value: "2026-09-29", aria: "2026-09-29" });
    expect(dateRailSlots("2026-09-09").map(s => s.label)).toEqual(["06", "07", "08", "09", "10", "11", "12"]);
  });

  test("Group: Day 1–7 keyed by offset; empty slots outside the span", () => {
    const slots = dayRailSlots(2, 7);
    expect(slots.map((s) => [s.key, s.value, s.label, s.aria])).toEqual([
      [-3, null, "", ""],
      [-2, null, "", ""],
      [-1, 1, "1", "Day 1"],
      [0, 2, "2", "Day 2"],
      [1, 3, "3", "Day 3"],
      [2, 4, "4", "Day 4"],
      [3, 5, "5", "Day 5"],
    ]);
    expect(dayRailSlots(7, 7).map((s) => s.value)).toEqual([4, 5, 6, 7, null, null, null]);
    expect(slots.every((s) => s.stamp === null)).toBe(true); // no label above the sandbox's stamp (T29 Q7)
  });

  test("the stamp's month is three letters every month (en-GB would give \"Sept\")", () => {
    expect(["2026-05-04", "2026-06-04", "2026-09-04"].map(railMonth)).toEqual(["May", "Jun", "Sep"]);
    expect(dateRailSlots("2026-09-01")[3].sub).toBe("Sep");
  });

  test("the departing end stays in view across New Year and the weekday travels with its date", () => {
    const days = dateRailSlots("2027-01-01", -1);
    expect(days.map(d => d.offset)).toEqual([-4, -3, -2, -1, 0, 1, 2, 3]);
    expect(days[0].value).toBe("2026-12-28");
    expect(days[3].weekday).toBe(dateRailSlots("2026-12-31")[3].weekday);
    expect(days[4]).toMatchObject({ label: "01", stamp: "Jan", sub: "Jan" });
    const reversed = dateRailSlots("2026-12-31", 2);
    expect(reversed.map(d => d.offset)).toEqual([-3, -2, -1, 0, 1, 2, 3, 4, 5]);
    expect(reversed[4].weekday).toBe(days[4].weekday);
  });
});

describe("Home's elapsed day line", () => {
  test("15:00 is 62.5% of a station interval after today, independent of selection", () => {
    const now = new Date(2026, 8, 15, 15);
    expect(railTimeOffset("2026-09-15", now)).toBe(0.625);
    expect(railTimeOffset("2026-09-12", now)).toBe(3.625);
    expect(railTimeOffset("2026-09-16", now)).toBe(-0.375);
    expect(elapsedRailFraction(0.625, 0)).toBe(0.578125);
  });

  test("midnight reaches the next station, including year boundaries", () => {
    expect(railTimeOffset("2026-12-31", new Date(2027, 0, 1))).toBe(1);
    expect(railTimeOffset("2027-01-01", new Date(2027, 0, 1))).toBe(0);
    expect(railTimeOffset("2027-01-01", new Date(2026, 11, 31, 23, 59, 59))).toBeCloseTo(-1 / 86400, 9);
  });

  test("a half-day drag stays continuous across a focus change and clips distant dates", () => {
    expect(elapsedRailFraction(0.625, 0.5)).toBe(elapsedRailFraction(-0.375, -0.5));
    expect(elapsedRailFraction(3.75, 0)).toBe(0.96875);
    expect(elapsedRailFraction(-8, 0)).toBe(0);
    expect(elapsedRailFraction(8, 0)).toBe(1);
  });
});

// Day rail slots (V3.3 T42): the only data difference between Home's rail and the sandbox's.
import { describe, expect, test } from "vitest";
import { dateRailSlots, dayRailSlots, RAIL_RADIUS, railMonth } from "../../../src/lib/timeline/railSlots";

describe("rail slots", () => {
  test("Home: 7 dates keyed by date, padded numbers, the month under every 1st, each day's stamp month (T29)", () => {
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
  });
});

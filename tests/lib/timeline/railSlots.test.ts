// Day rail slots (V3.3 T42): the only data difference between Home's rail and the sandbox's.
import { describe, expect, test } from "vitest";
import { dateRailSlots, dayRailSlots, RAIL_RADIUS } from "../../../src/lib/timeline/railSlots";

describe("rail slots", () => {
  test("Home: 7 dates keyed by date, padded numbers, the month under the focus and on every 1st", () => {
    const slots = dateRailSlots("2026-09-29");
    expect(slots).toHaveLength(RAIL_RADIUS * 2 + 1);
    expect(slots.map((s) => [s.key, s.offset, s.label, s.sub])).toEqual([
      ["2026-09-26", -3, "26", null],
      ["2026-09-27", -2, "27", null],
      ["2026-09-28", -1, "28", null],
      ["2026-09-29", 0, "29", "Sept"],
      ["2026-09-30", 1, "30", null],
      ["2026-10-01", 2, "01", "Oct"],
      ["2026-10-02", 3, "02", null],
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
  });
});

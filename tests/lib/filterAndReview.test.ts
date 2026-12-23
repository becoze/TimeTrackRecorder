// Characterization: pins today's behaviour (V3.3 T31). Zone: Australia/Sydney.
import { afterEach, describe, expect, test, vi } from "vitest";
import type { ActivityObject, Category } from "../../src/lib/models/types";
import {
  applyUsageFilter,
  completeDayPair,
  completeTimePair,
  defaultSelectedColours,
  emptyUsageFilter,
  isUsageFilterApplied,
  parseHm,
  setDayPair,
  type UsageFilterState,
} from "../../src/lib/filter/usageFilter";
import { buildDaySummary, formatDuration, sharePercent } from "../../src/lib/review/daySummary";
import { activityTitle, arcClip, dialSegments } from "../../src/lib/review/dayDial";
import { localDateMinutesToUtcIso } from "../../src/lib/timeline/aoInterval";

const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return localDateMinutesToUtcIso(date, h * 60 + m);
};
const ao = (id: number, start_at: string, end_at: string, colour = "#AAAAAA", topic = `t${id}`): ActivityObject => ({
  id,
  uuid: `u${id}`,
  topic,
  category_ids: [],
  colour,
  start_at,
  end_at,
  note: null,
  parent_id: null,
  start_col: null,
  end_col: null,
  turn_min: null,
  start_slot: 0,
  end_slot: 0,
  created_at: "",
  updated_at: "",
  deleted_at: null,
});

const rows = [
  ao(1, at("2026-01-05", "09:00"), at("2026-01-05", "10:00"), "#AAAAAA"), // 60 min line
  ao(2, at("2026-01-05", "12:00"), at("2026-01-05", "12:00"), "#AAAAAA"), // dot
  ao(3, at("2026-01-06", "22:00"), at("2026-01-07", "03:00"), "#BBBBBB"), // overnight 300 min
  ao(4, at("2026-01-08", "08:00"), at("2026-01-08", "08:20"), "#aaaaaa"), // 20 min, lower-case hex
];
const filter = (patch: Partial<UsageFilterState>): UsageFilterState => ({
  ...emptyUsageFilter(),
  selectedColours: ["#AAAAAA", "#BBBBBB"],
  ...patch,
});
const ids = (f: UsageFilterState) => applyUsageFilter(rows, f).map((r) => r.id);

describe("usage filter", () => {
  test("no colour selected → nothing; colours match case-insensitively", () => {
    expect(ids({ ...emptyUsageFilter() })).toEqual([]);
    expect(ids(filter({ selectedColours: ["#aaaaaa"] }))).toEqual([1, 2, 4]);
  });

  test("day range (either order) matches any segment day", () => {
    expect(ids(filter({ dayFrom: "2026-01-07", dayTo: "2026-01-06" }))).toEqual([3]);
    expect(ids(filter({ dayFrom: "2026-01-07", dayTo: "2026-01-08" }))).toEqual([3, 4]);
  });

  test("time window overlaps segment minutes; a Dot counts when inside", () => {
    expect(ids(filter({ timeFrom: "11:00", timeTo: "13:00" }))).toEqual([2]);
    expect(ids(filter({ timeFrom: "02:00", timeTo: "02:30" }))).toEqual([3]);
  });

  test("duration bounds apply to Lines only; max above the cap means unbounded", () => {
    expect(ids(filter({ durationMin: 30 }))).toEqual([1, 2, 3]);
    expect(ids(filter({ durationMax: 30 }))).toEqual([2, 4]);
    expect(ids(filter({ durationMax: 121 }))).toEqual([1, 2, 3, 4]);
  });

  test("QA-N1 (fixed in T43): Line only shows Lines, Dot only shows Dots, neither ticked shows both", () => {
    expect(ids(filter({ includeLine: true, includeDot: false }))).toEqual([1, 3, 4]);
    expect(ids(filter({ includeLine: false, includeDot: true }))).toEqual([2]);
    expect(ids(filter({ includeLine: false, includeDot: false }))).toEqual([1, 2, 3, 4]);
    expect(ids(filter({ includeLine: true, includeDot: true }))).toEqual([1, 2, 3, 4]);
  });

  // V3.3 T43 Step 0: the branches the cases above don't reach, pinned before the refactor.
  describe("T43 gap cases", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    test("an activity with no colour counts as colour \"\"", () => {
      const noColour = { ...ao(9, at("2026-01-05", "09:00"), at("2026-01-05", "10:00")), colour: null as unknown as string };
      expect(applyUsageFilter([noColour], filter({ selectedColours: ["#AAAAAA"] }))).toEqual([]);
      expect(applyUsageFilter([noColour], filter({ selectedColours: ["#AAAAAA", ""] })).map((r) => r.id)).toEqual([9]);
    });

    test("a Doing that started this instant has no day segments, so it never matches", () => {
      const start = at("2026-01-05", "09:00");
      vi.useFakeTimers();
      vi.setSystemTime(new Date(start));
      expect(applyUsageFilter([ao(9, start, "open")], filter({}))).toEqual([]);
    });

    test("time window inside a day range (either order): segments outside the days don't count", () => {
      expect(ids(filter({ dayFrom: "2026-01-06", dayTo: "2026-01-06", timeFrom: "01:00", timeTo: "02:00" }))).toEqual([]);
      expect(ids(filter({ dayFrom: "2026-01-07", dayTo: "2026-01-06", timeFrom: "01:00", timeTo: "02:00" }))).toEqual([3]);
      expect(ids(filter({ dayFrom: "2026-01-05", dayTo: "2026-01-08", timeFrom: "08:00", timeTo: "09:30" }))).toEqual([1, 4]);
    });
  });

  test("pair completion and parsing helpers", () => {
    expect(parseHm("7:05")).toBe(425);
    expect(parseHm("24:00")).toBe(1440);
    expect(parseHm("25:00")).toBeNull();
    expect(completeDayPair("2026-01-05", null)).toEqual({ dayFrom: "2026-01-05", dayTo: "2026-01-05" });
    expect(completeTimePair(null, "9:30")).toEqual({ timeFrom: "00:00", timeTo: "09:30" });
    expect(completeTimePair("24:00", null)).toEqual({ timeFrom: "00:00", timeTo: "23:59" });
    expect(defaultSelectedColours("#aaaaaa", ["#AAAAAA", "#bbbbbb", ""])).toEqual(["#AAAAAA", "#BBBBBB"]);
  });

  test("a day set on one side keeps the pair in order, swapping when they cross (V3.4 T53)", () => {
    expect(setDayPair(null, null, "from", "2026-03-04")).toEqual({ dayFrom: "2026-03-04", dayTo: null });
    expect(setDayPair("2026-03-04", "2026-03-10", "to", "2026-03-20")).toEqual({ dayFrom: "2026-03-04", dayTo: "2026-03-20" });
    expect(setDayPair("2026-03-04", "2026-03-10", "from", "2026-03-15")).toEqual({ dayFrom: "2026-03-10", dayTo: "2026-03-15" });
    expect(setDayPair("2026-03-04", "2026-03-10", "to", "2026-03-01")).toEqual({ dayFrom: "2026-03-01", dayTo: "2026-03-04" });
  });
});

describe("usage filter applied (T26 Q8)", () => {
  const reset = ["#AA0000", "#00BB00"];
  const base = { ...emptyUsageFilter(), selectedColours: ["#aa0000", "#00BB00"] };

  test("the reset filter is not applied, whatever the colours' case or order", () => {
    expect(isUsageFilterApplied(base, reset)).toBe(false);
    expect(isUsageFilterApplied({ ...base, selectedColours: ["#00bb00", "#AA0000"] }, reset)).toBe(false);
  });

  test("any narrowed field, or a colour picked or dropped, is applied", () => {
    expect(isUsageFilterApplied({ ...base, dayFrom: "2026-10-01" }, reset)).toBe(true);
    expect(isUsageFilterApplied({ ...base, includeDot: false }, reset)).toBe(true);
    expect(isUsageFilterApplied({ ...base, durationMin: 10 }, reset)).toBe(true);
    expect(isUsageFilterApplied({ ...base, selectedColours: ["#AA0000"] }, reset)).toBe(true);
    expect(isUsageFilterApplied({ ...base, selectedColours: [...reset, "#0000CC"] }, reset)).toBe(true);
  });
});

describe("review day summary", () => {
  test("counts only the part of each activity on that local day", () => {
    const s = buildDaySummary(rows, "2026-01-06", []);
    expect(s.totalMinutes).toBe(120); // 22:00 → 24:00
    expect(s.activities).toEqual([
      { id: 3, topic: "t3", colour: "#BBBBBB", kind: "line", start_time: "22:00", end_time: "24:00", durationMinutes: 120 },
    ]);
  });

  // CQ-B.2 (T32): buckets by the tag picked on each activity.
  const cat = (id: number, name: string, parent_id: number | null, sort_order: number): Category => ({
    id, uuid: `c${id}`, name, colour: null, parent_id, sort_order, updated_at: "", deleted_at: null,
  });
  const cats = [cat(1, "Work", null, 1), cat(2, "Dev", 1, 1), cat(3, "Home", null, 2), cat(4, "Dev", 3, 1)];
  const tagged = (category_ids: number[], id: number, from: string, to: string): ActivityObject => ({
    ...ao(id, at("2026-01-05", from), at("2026-01-05", to)),
    category_ids,
  });

  test("multi-tag time counts in each tag; nested tags show their path; longest first, ties in tree order, Uncategorized last", () => {
    const day = [
      tagged([2, 3], 1, "09:00", "10:00"), // 60 → Work › Dev and Home
      tagged([4], 2, "10:00", "10:30"), // 30 → Home › Dev
      tagged([], 3, "11:00", "11:45"), // 45 → Uncategorized
      tagged([1], 4, "12:00", "12:30"), // 30 → Work (tie with Home › Dev: Work is first in the tree)
      tagged([], 5, "13:00", "13:00"), // dot → Uncategorized
    ];
    const s = buildDaySummary(day, "2026-01-05", cats);
    expect(s.totalMinutes).toBe(165);
    expect(s.categories).toEqual([
      { id: 2, name: "Work › Dev", durationMinutes: 60, activityCount: 1 },
      { id: 3, name: "Home", durationMinutes: 60, activityCount: 1 },
      { id: 1, name: "Work", durationMinutes: 30, activityCount: 1 },
      { id: 4, name: "Home › Dev", durationMinutes: 30, activityCount: 1 },
      { id: null, name: "Uncategorized", durationMinutes: 45, activityCount: 2 },
    ]);
  });

  test("no untagged activity → no Uncategorized row; tags missing from the list are ignored; empty day → no rows", () => {
    expect(buildDaySummary([tagged([3], 1, "09:00", "10:00")], "2026-01-05", cats).categories).toEqual([
      { id: 3, name: "Home", durationMinutes: 60, activityCount: 1 },
    ]);
    expect(buildDaySummary([tagged([9], 1, "09:00", "10:00")], "2026-01-05", cats).categories).toEqual([
      { id: null, name: "Uncategorized", durationMinutes: 60, activityCount: 1 },
    ]);
    expect(buildDaySummary(rows, "2026-02-01", cats).categories).toEqual([]);
  });

  test("duration text and share", () => {
    expect([0, 45, 60, 135].map(formatDuration)).toEqual(["0m", "45m", "1h", "2h 15m"]);
    expect(sharePercent(1, 3)).toBe(33);
    expect(sharePercent(5, 0)).toBe(0);
  });

  test("bars use the same day rows as the clock, ordered by start, including Dots and missing tags", () => {
    const day = [
      tagged([2], 3, "11:00", "11:05"),
      tagged([2, 3], 1, "09:00", "10:00"),
      tagged([9], 4, "12:00", "13:00"),
      tagged([2], 2, "10:00", "10:00"),
    ];
    const { segments, activities } = buildDaySummary(day, "2026-01-05", cats);
    expect(segments.get(2)).toEqual(activities.slice(0, 3));
    expect(segments.get(3)?.[0]).toBe(activities[0]);
    expect(segments.get(null)).toEqual([activities[3]]);
    expect(activityTitle(activities[0])).toBe("t1 · 09:00 – 10:00 · 1h");
    expect(activityTitle(activities[1])).toBe("t2 · 10:00 · Dot");
    expect(activityTitle({ ...activities[0], topic: "" })).toContain("Untitled");
  });

  test("a Doing starts at zero and extends as the same local minute clock ticks", () => {
    const day = [ao(1, new Date(2026, 0, 5, 9, 0, 43).toISOString(), "open")];
    const read = (time: string) => buildDaySummary(day, "2026-01-05", cats, new Date(at("2026-01-05", time)));
    expect(read("09:00").activities[0]).toMatchObject({ kind: "doing", durationMinutes: 0 });
    expect(read("09:21").totalMinutes).toBe(20);
  });

  test("clock arcs turn clockwise from midnight, including a complete day and an empty span", () => {
    const quarter = arcClip(0, 360, 40, 48);
    expect(quarter).toContain("50.000% 2.000%");
    expect(quarter).toContain("98.000% 50.000%");
    expect(quarter).toContain("90.000% 50.000%");
    const full = arcClip(0, 1440, 40, 48);
    expect(full).toContain("2.029% 51.675%");
    expect(arcClip(0, 0, 40, 48)).not.toContain("NaN");
  });

  test("the dial stacks overlaps inward, and reuses the outer ring at a shared station", () => {
    const day = [
      tagged([], 1, "00:00", "02:00"),
      tagged([], 2, "00:00", "01:00"),
      tagged([], 3, "01:00", "01:00"),
      tagged([], 4, "02:00", "03:00"),
    ];
    const arcs = dialSegments(buildDaySummary(day, "2026-01-05", cats).activities);
    expect(arcs[0].clip).toContain("50.000% 2.400%");
    expect(arcs[1].clip).toContain("50.000% 7.800%");
    expect(arcs[2].clip.startsWith("circle(")).toBe(true);
    expect(arcs[3].clip).toContain("73.800% 8.777%");
  });
});

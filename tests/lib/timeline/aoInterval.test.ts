// Characterization: pins today's behaviour (V3.3 T31). Zone: Australia/Sydney (AEST +10 / AEDT +11).
import { describe, expect, test } from "vitest";
import {
  absoluteMinutes,
  aoDaySegments,
  aoDurationMinutes,
  aoLocalEndDate,
  aoLocalStartDate,
  aoLocalTimeLabels,
  aoKind,
  aoTouchesDate,
  editorEndpoint,
  encodeChronologicalSpan,
  encodeLocalEndpoints,
  fromAbsoluteMinutes,
  isCrossLocalDay,
  isDotUtc,
  labelSegmentIndex,
  localDateMinutesToUtcIso,
  utcIsoToLocalParts,
} from "../../../src/lib/timeline/aoInterval";
import {
  assertAoEndAt,
  assertAoStartAt,
  DOING_END,
  isDoingEnd,
  isUtcIsoInstant,
  resolveEndAt,
} from "../../../src/lib/timeline/doing";

/** Local wall time in Sydney → stored UTC instant. */
const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return localDateMinutesToUtcIso(date, h * 60 + m);
};

describe("editor date and time fields", () => {
  test("pads one-digit hours, ignores optional seconds and accepts the following midnight", () => {
    const day = "2026-09-15";
    expect(editorEndpoint(" 2026-09-15 ", " 9:03:55 ")).toEqual({
      date: day, time: "09:03", instant: Date.parse(at(day, "09:03")),
    });
    expect(editorEndpoint(day, "24:00")?.instant).toBe(Date.parse(at("2026-09-16", "00:00")));
  });

  test.each(["24:01", "12:60", "25:00", "1:9", "09", "9:00:1", ""])("rejects %j", (time) => {
    expect(editorEndpoint("2026-09-15", time)).toBeNull();
  });

  test("checks the calendar format and compares actual local times on a daylight saving change", () => {
    expect(editorEndpoint("15/09/2026", "01:30")).toBeNull();
    expect(editorEndpoint("2026-14-15", "01:30")).toBeNull();
    const first = editorEndpoint("2026-10-04", "01:30")!;
    const last = editorEndpoint("2026-10-04", "03:30")!;
    expect(last.instant - first.instant).toBe(3_600_000);
  });
});

describe("UTC storage ↔ local parts", () => {
  test("summer (AEDT +11) and winter (AEST +10)", () => {
    expect(utcIsoToLocalParts("2026-01-01T00:30:00.000Z")).toEqual({ date: "2026-01-01", minutes: 690 });
    expect(utcIsoToLocalParts("2026-07-01T00:30:00.000Z")).toEqual({ date: "2026-07-01", minutes: 630 });
    expect(localDateMinutesToUtcIso("2026-01-01", 690)).toBe("2026-01-01T00:30:00.000Z");
    expect(localDateMinutesToUtcIso("2026-07-01", 630)).toBe("2026-07-01T00:30:00.000Z");
  });

  test("1440 minutes means the next local midnight", () => {
    expect(localDateMinutesToUtcIso("2026-07-01", 1440)).toBe(localDateMinutesToUtcIso("2026-07-02", 0));
  });

  test("invalid instant throws", () => {
    expect(() => utcIsoToLocalParts("not a date")).toThrow("Invalid UTC instant");
  });
});

describe("Dot, Line, Doing", () => {
  test("Dot = same instant within 1s; Doing is never a Dot", () => {
    expect(isDotUtc("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.900Z")).toBe(true);
    expect(isDotUtc("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:01.000Z")).toBe(false);
    expect(isDotUtc("2026-01-01T00:00:00.000Z", DOING_END)).toBe(false);
  });

  test("aoKind: a running Doing first, then a Dot, else a Line (T26 CHK-2)", () => {
    expect(aoKind("2026-01-01T00:00:00.000Z", DOING_END)).toBe("doing");
    expect(aoKind("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.500Z")).toBe("dot");
    expect(aoKind("2026-01-01T00:00:00.000Z", "2026-01-01T00:30:00.000Z")).toBe("line");
  });

  test("doing sentinel helpers", () => {
    expect(DOING_END).toBe("open");
    expect(isDoingEnd("open")).toBe(true);
    expect(isDoingEnd("2026-01-01T00:00:00.000Z")).toBe(false);
    const now = new Date("2026-03-01T10:00:00.000Z");
    expect(resolveEndAt("open", now)).toBe("2026-03-01T10:00:00.000Z");
    expect(resolveEndAt("2026-01-01T00:00:00.000Z", now)).toBe("2026-01-01T00:00:00.000Z");
  });

  test("UTC instant validation used by the bundle parser", () => {
    expect(isUtcIsoInstant("2026-01-01T00:00:00Z")).toBe(true);
    expect(isUtcIsoInstant("2026-01-01T00:00:00+11:00")).toBe(false);
    expect(isUtcIsoInstant("open")).toBe(false);
    expect(() => assertAoStartAt("open", "f")).toThrow('Invalid bundle: f must be a UTC instant');
    expect(() => assertAoEndAt("open", "f")).not.toThrow();
    expect(() => assertAoEndAt("tomorrow", "f")).toThrow('a UTC instant or "open"');
  });

  test("duration: whole minutes, Dots 0, Doing up to now", () => {
    expect(aoDurationMinutes(at("2026-01-01", "09:00"), at("2026-01-01", "10:30"))).toBe(90);
    expect(aoDurationMinutes(at("2026-01-01", "09:00"), at("2026-01-01", "09:00"))).toBe(0);
    const now = new Date(at("2026-01-01", "11:00"));
    expect(aoDurationMinutes(at("2026-01-01", "09:00"), DOING_END, now)).toBe(120);
  });
});

describe("day segments", () => {
  test("same-day line is one full segment", () => {
    expect(aoDaySegments(at("2026-01-01", "09:00"), at("2026-01-01", "10:30"))).toEqual([
      { date: "2026-01-01", startMinutes: 540, endMinutes: 630, role: "full" },
    ]);
  });

  test("Dot is one zero-length full segment", () => {
    expect(aoDaySegments(at("2026-01-01", "09:00"), at("2026-01-01", "09:00"))).toEqual([
      { date: "2026-01-01", startMinutes: 540, endMinutes: 540, role: "full" },
    ]);
  });

  test("overnight splits into start-stub + end-stub", () => {
    expect(aoDaySegments(at("2026-01-01", "22:00"), at("2026-01-02", "02:00"))).toEqual([
      { date: "2026-01-01", startMinutes: 1320, endMinutes: 1440, role: "start-stub" },
      { date: "2026-01-02", startMinutes: 0, endMinutes: 120, role: "end-stub" },
    ]);
  });

  test("ending exactly at midnight stays one full segment", () => {
    expect(aoDaySegments(at("2026-01-01", "22:00"), at("2026-01-02", "00:00"))).toEqual([
      { date: "2026-01-01", startMinutes: 1320, endMinutes: 1440, role: "full" },
    ]);
  });

  test("three days → start-stub, mid-stub, end-stub", () => {
    const segs = aoDaySegments(at("2026-01-01", "20:00"), at("2026-01-03", "04:00"));
    expect(segs.map((s) => [s.date, s.role, s.startMinutes, s.endMinutes])).toEqual([
      ["2026-01-01", "start-stub", 1200, 1440],
      ["2026-01-02", "mid-stub", 0, 1440],
      ["2026-01-03", "end-stub", 0, 240],
    ]);
  });

  test("PINNED: across DST start a 2h activity paints 3h of local clock (01:00 → 04:00)", () => {
    const start = at("2026-10-04", "01:00"); // AEST
    const end = "2026-10-03T17:00:00.000Z"; // 04:00 AEDT, two real hours later
    expect(aoDurationMinutes(start, end)).toBe(120);
    expect(aoDaySegments(start, end)).toEqual([
      { date: "2026-10-04", startMinutes: 60, endMinutes: 240, role: "full" },
    ]);
  });

  test("label goes on the longer segment; ties keep the first", () => {
    expect(
      labelSegmentIndex([
        { date: "a", startMinutes: 1320, endMinutes: 1440, role: "start-stub" },
        { date: "b", startMinutes: 0, endMinutes: 300, role: "end-stub" },
      ]),
    ).toBe(1);
    expect(
      labelSegmentIndex([
        { date: "a", startMinutes: 1380, endMinutes: 1440, role: "start-stub" },
        { date: "b", startMinutes: 0, endMinutes: 60, role: "end-stub" },
      ]),
    ).toBe(0);
  });

  test("aoTouchesDate follows the segments", () => {
    const s = at("2026-01-01", "22:00");
    const e = at("2026-01-02", "02:00");
    expect(["2025-12-31", "2026-01-01", "2026-01-02", "2026-01-03"].map((d) => aoTouchesDate(s, e, d))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });
});

describe("absolute minutes and encoding", () => {
  test("absolute ↔ date + minutes, including negatives", () => {
    expect(absoluteMinutes("2026-01-01", "2026-01-03", 30)).toBe(2910);
    expect(fromAbsoluteMinutes("2026-01-01", 2910)).toEqual({ date: "2026-01-03", minutes: 30 });
    expect(fromAbsoluteMinutes("2026-01-01", -30)).toEqual({ date: "2025-12-31", minutes: 1410 });
    expect(fromAbsoluteMinutes("2026-01-01", 1440)).toEqual({ date: "2026-01-02", minutes: 0 });
  });

  test("chronological encode swaps reversed endpoints; local encode does not", () => {
    const fwd = encodeChronologicalSpan("2026-01-01", "2026-01-01", 600, "2026-01-01", 540);
    expect(fwd).toEqual({ start_at: at("2026-01-01", "09:00"), end_at: at("2026-01-01", "10:00") });
    expect(encodeLocalEndpoints("2026-01-01", 600, "2026-01-01", 540)).toEqual({
      start_at: at("2026-01-01", "10:00"),
      end_at: at("2026-01-01", "09:00"),
    });
  });

  test("local start / end dates, cross-day flag and editor labels", () => {
    const s = at("2026-01-01", "22:00");
    const e = at("2026-01-02", "02:15");
    expect(aoLocalStartDate(s)).toBe("2026-01-01");
    expect(aoLocalEndDate(e)).toBe("2026-01-02");
    expect(isCrossLocalDay(s, e)).toBe(true);
    expect(isCrossLocalDay(s, s)).toBe(false);
    expect(aoLocalTimeLabels(s, e)).toEqual({ start_time: "22:00", end_time: "02:15" });
  });
});

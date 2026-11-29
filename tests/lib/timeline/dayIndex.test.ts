// Per-day index (V3.3 T40): a frame reads only the visible days' buckets, and the result is the
// same list the old full scan gave. Zone pinned to Australia/Sydney (vitest config).
import { describe, expect, test } from "vitest";
import {
  buildDayIndex,
  dayEntriesFrom,
  segmentsForSpan,
  storedSpanAbs,
  type AbsSpan,
  type DayEntry,
} from "../../../src/lib/timeline/dayIndex";
import { DOING_END, isDoingEnd } from "../../../src/lib/timeline/doing";
import { addDays } from "../../../src/lib/timeline/timeMath";
import type { ActivityObject } from "../../../src/lib/models/types";

const ORIGIN = "2026-09-10";
const NOW = new Date("2026-09-15T02:00:00.000Z"); // 12:00 in Sydney

let nextId = 1;
/** Local Sydney time (UTC+10 in September) → UTC instant. */
function at(date: string, hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + ((h - 10) * 60 + m) * 60_000).toISOString();
}
function ao(start: string, end: string, topic = "x"): ActivityObject {
  const id = nextId++;
  return {
    id,
    uuid: `u${id}`,
    topic,
    colour: null,
    start_at: start,
    end_at: end,
    note: null,
    parent_id: null,
    start_col: null,
    end_col: null,
    turn_min: null,
    start_slot: 0,
    end_slot: 0,
    category_ids: [],
    created_at: start,
    updated_at: start,
    deleted_at: null,
  };
}

const rows: ActivityObject[] = [
  ao(at("2026-09-15", "07:00"), at("2026-09-15", "08:00"), "line"),
  ao(at("2026-09-15", "12:30"), at("2026-09-15", "12:30"), "dot"),
  ao(at("2026-09-15", "21:00"), at("2026-09-16", "01:00"), "overnight"),
  ao(at("2026-09-13", "22:00"), at("2026-09-16", "06:00"), "three days"),
  ao(at("2026-09-14", "20:00"), at("2026-09-15", "00:00"), "ends at midnight"),
  ao(at("2026-09-15", "09:00"), DOING_END, "doing"),
  ao(at("2026-09-15", "09:30"), at("2026-09-15", "10:00"), "late line"),
];

/** The old canvas logic: scan every activity for every day (the oracle). */
function scanEntries(all: ActivityObject[], date: string, live: Map<number, AbsSpan>): DayEntry[] {
  const out: DayEntry[] = [];
  for (const a of all) {
    let span = live.get(a.id);
    if (!span) {
      const s = storedSpanAbs(a, ORIGIN, NOW);
      span = isDoingEnd(a.end_at)
        ? s
        : { startAbs: Math.min(s.startAbs, s.endAbs), endAbs: Math.max(s.startAbs, s.endAbs) };
    }
    const seg = segmentsForSpan(ORIGIN, span.startAbs, span.endAbs).find((x) => x.date === date);
    if (seg) out.push({ ao: a, seg, startAbs: span.startAbs, endAbs: span.endAbs });
  }
  return out;
}

const days = Array.from({ length: 8 }, (_, i) => addDays("2026-09-12", i));
const topics = (list: DayEntry[]) => list.map((e) => e.ao.topic);

describe("buildDayIndex", () => {
  const index = buildDayIndex(rows, ORIGIN);

  test("each stored activity is in every day it touches; Doing is kept apart", () => {
    expect(topics(index.byDate.get("2026-09-13") ?? [])).toEqual(["three days"]);
    expect(topics(index.byDate.get("2026-09-14") ?? [])).toEqual(["three days", "ends at midnight"]);
    expect(topics(index.byDate.get("2026-09-15") ?? [])).toEqual(["line", "dot", "overnight", "three days", "late line"]);
    expect(topics(index.byDate.get("2026-09-16") ?? [])).toEqual(["overnight", "three days"]);
    expect(index.doing.map((a) => a.topic)).toEqual(["doing"]);
  });
});

describe("dayEntriesFrom equals the full scan", () => {
  const index = buildDayIndex(rows, ORIGIN);
  const doing = rows.find((a) => a.topic === "doing")!;
  const doingLive = { ao: doing, span: storedSpanAbs(doing, ORIGIN, NOW) };

  test("no drag: stored buckets + the Doing, for every day", () => {
    for (const date of days) {
      const live = new Map([[doing.id, doingLive.span]]);
      expect(dayEntriesFrom(index, ORIGIN, date, [doingLive])).toEqual(scanEntries(rows, date, live));
    }
  });

  test("a drag across midnight: the dragged activity leaves its stored days and joins its live ones", () => {
    const dragged = rows.find((a) => a.topic === "late line")!;
    const moved: AbsSpan = { startAbs: 6 * 1440 + 23 * 60, endAbs: 7 * 1440 + 2 * 60 }; // 16 Sep 23:00 → 17 Sep 02:00
    for (const date of days) {
      const live = new Map([[doing.id, doingLive.span], [dragged.id, moved]]);
      expect(dayEntriesFrom(index, ORIGIN, date, [doingLive, { ao: dragged, span: moved }])).toEqual(
        scanEntries(rows, date, live),
      );
    }
  });
});

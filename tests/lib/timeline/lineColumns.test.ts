// Station columns (V3.4 T62): unplaced rows are placed once. On the upgrade (every row unplaced)
// the columns must equal what the old per-frame packing showed (ONE-2). Zone pinned to Sydney.
import { describe, expect, test } from "vitest";
import { activityOccupants, landing, mainLanePromotions, memberOccupants, nearestFreeColumn, newLineLanding, partsOf, placeActivities, placeMembers, slotsNear, straightenSpan, type Occupant } from "../../../src/lib/timeline/lineColumns";
import { assignLanes } from "../../../src/lib/timeline/laneLayout";
import { segmentsForSpan, storedSpanAbs } from "../../../src/lib/timeline/dayIndex";
import { DOING_END } from "../../../src/lib/timeline/doing";
import type { ActivityObject, GroupTemplateMember } from "../../../src/lib/models/types";

const NOW = new Date("2026-09-15T02:00:00.000Z"); // 12:00 in Sydney
/** Local Sydney time (UTC+10 in September) → UTC instant. */
const at = (date: string, minutes: number) =>
  new Date(Date.parse(`${date}T00:00:00.000Z`) + (minutes - 600) * 60_000).toISOString();
const hm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

let nextId = 1;
function ao(start: string, end: string, cols: [number | null, number | null] = [null, null]): ActivityObject {
  const id = nextId++;
  return {
    id,
    uuid: `u${id}`,
    topic: `t${id}`,
    colour: null,
    start_at: start,
    end_at: end,
    note: null,
    parent_id: null,
    start_col: cols[0],
    end_col: cols[1],
    turn_min: null,
    start_slot: 0,
    end_slot: 0,
    category_ids: [],
    created_at: start,
    updated_at: start,
    deleted_at: null,
  };
}
const day = (d: string, from: string, to: string, cols?: [number | null, number | null]) =>
  ao(at(d, hm(from)), at(d, hm(to)), cols);
const sortStore = (rows: ActivityObject[]) =>
  [...rows].sort((a, b) => (a.start_at === b.start_at ? a.id - b.id : a.start_at.localeCompare(b.start_at)));
const noPrefs = () => undefined;

/**
 * The old per-frame packing, as `useCanvasShell` ran it before T62 (`laneInputs` / `packedLane`):
 * per calendar day, preferred lane from the saved order, a continuing part pinned to the lane
 * of its start day. Returns each row's lane on its start day.
 */
function oldLayout(rows: ActivityObject[], prefOf: (uuid: string) => number | undefined): Map<number, number> {
  const origin = "2026-09-01";
  const byDay = new Map<string, { row: ActivityObject; startMinutes: number; endMinutes: number; openTop: boolean }[]>();
  const startDay = new Map<number, string>();
  for (const row of rows) {
    const s = storedSpanAbs(row, origin, NOW);
    for (const seg of segmentsForSpan(origin, Math.min(s.startAbs, s.endAbs), Math.max(s.startAbs, s.endAbs))) {
      byDay.set(seg.date, [...(byDay.get(seg.date) ?? []), { row, startMinutes: seg.startMinutes, endMinutes: seg.endMinutes, openTop: seg.openTop }]);
      if (!seg.openTop) startDay.set(row.id, seg.date);
    }
  }
  const memo = new Map<string, Map<number, number>>();
  const lanesOfDay = (d: string): Map<number, number> => {
    const hit = memo.get(d);
    if (hit) return hit;
    const parts = byDay.get(d) ?? [];
    const lanes = assignLanes(
      parts.map((p) => ({
        id: p.row.id,
        startMinutes: p.startMinutes,
        endMinutes: p.endMinutes,
        preferredLane: prefOf(p.row.uuid),
        fixedLane: p.openTop ? (lanesOfDay(startDay.get(p.row.id) ?? d).get(p.row.id) ?? 0) : undefined,
      })),
    );
    const map = new Map(lanes.map((l) => [Number(l.id), l.lane]));
    memo.set(d, map);
    return map;
  };
  return new Map(rows.map((r) => [r.id, lanesOfDay(startDay.get(r.id) ?? "") .get(r.id) ?? 0]));
}

/** Small seeded generator (mulberry32), so a failure can be replayed. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDay(seed: number): { rows: ActivityObject[]; prefs: Map<string, number> } {
  const r = rng(seed);
  const rows: ActivityObject[] = [];
  const days = ["2026-09-13", "2026-09-14"];
  const count = 3 + Math.floor(r() * 10);
  for (let i = 0; i < count; i++) {
    const d = days[Math.floor(r() * days.length)];
    // Starts on a 30-minute grid so touching ends and same-time starts happen often.
    const start = Math.floor(r() * 47) * 30;
    const kind = r();
    const length = kind < 0.2 ? 0 : Math.floor(r() * 20) * 30; // Dots, Lines, some overnight
    rows.push(ao(at(d, start), at(d, start + length)));
  }
  if (r() < 0.3) rows.push(ao(at("2026-09-15", 9 * 60), DOING_END)); // a Doing row ends at now
  const prefs = new Map<string, number>();
  for (const row of rows) if (r() < 0.4) prefs.set(row.uuid, Math.floor(r() * 4));
  return { rows: sortStore(rows), prefs };
}

describe("placeActivities: the upgrade keeps the old layout (ONE-2)", () => {
  test("300 random days: every activity gets the column it showed", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { rows, prefs } = randomDay(seed);
      const prefOf = (uuid: string) => prefs.get(uuid);
      expect({ seed, columns: placeActivities(rows, prefOf, NOW) }).toEqual({ seed, columns: oldLayout(rows, prefOf) });
    }
  });

  test("saved order wins among overlaps; touching ends share; an overnight row keeps its start day's column", () => {
    const a = day("2026-09-14", "09:00", "11:00");
    const b = day("2026-09-14", "09:30", "10:30");
    const c = day("2026-09-14", "11:00", "12:00"); // touches a's end
    const night = ao(at("2026-09-14", hm("22:00")), at("2026-09-15", hm("02:00")));
    const early = day("2026-09-15", "01:00", "03:00"); // overlaps night's continuation
    const rows = sortStore([a, b, c, night, early]);
    const prefs = new Map([[b.uuid, 0], [a.uuid, 1]]);
    const cols = placeActivities(rows, (u) => prefs.get(u), NOW);
    expect([cols.get(a.id), cols.get(b.id), cols.get(c.id), cols.get(night.id), cols.get(early.id)]).toEqual([1, 0, 0, 0, 1]);
  });

  test("later rows: placed ones stay pinned, unplaced ones take the leftmost free column at their time", () => {
    const placed = day("2026-09-14", "09:00", "11:00", [0, 0]);
    const right = day("2026-09-14", "09:00", "10:00", [3, 3]);
    const fresh = day("2026-09-14", "09:30", "10:30"); // column 0 and 3 taken → 1
    const later = day("2026-09-14", "12:00", "13:00"); // nothing then → 0
    const cols = placeActivities(sortStore([placed, right, fresh, later]), noPrefs, NOW);
    expect(Object.fromEntries(cols)).toEqual({ [fresh.id]: 1, [later.id]: 0 });
  });

  test("a turned placed row blocks its end column on the day it continues into", () => {
    const night = ao(at("2026-09-14", hm("22:00")), at("2026-09-15", hm("02:00")), [2, 0]);
    const fresh = day("2026-09-15", "01:00", "01:30");
    expect(placeActivities(sortStore([night, fresh]), noPrefs, NOW).get(fresh.id)).toBe(1);
  });
});

describe("placeMembers", () => {
  const member = (id: number, group_id: number, offset_min: number, duration_min: number, col: number | null = null): GroupTemplateMember => ({
    id,
    uuid: `m${id}`,
    group_id,
    topic: "x",
    colour: "#123456",
    note: null,
    offset_min,
    duration_min,
    start_col: col,
    end_col: col,
    turn_min: null,
    start_slot: 0,
    end_slot: 0,
    sort_order: id,
    updated_at: "2026-01-01T00:00:00.000Z",
    deleted_at: null,
    category_ids: [],
  });

  test("each group packs on its own; saved order first; placed members stay", () => {
    const rows = [member(1, 1, 0, 60), member(2, 1, 30, 60), member(3, 2, 0, 60), member(4, 1, 0, 30, 5)];
    const prefs = new Map([["m2", 0]]);
    const cols = placeMembers(rows, (u) => prefs.get(u));
    expect(Object.fromEntries(cols)).toEqual({ 1: 1, 2: 0, 3: 0 });
  });
});

describe("nearestFreeColumn", () => {
  const span = { start: 600, end: 660 };
  test("the drawn column when free; else the nearest free, left on a tie; touching ends don't block", () => {
    expect(nearestFreeColumn(2, span, [])).toBe(2);
    const at = (col: number, start: number, end: number, slot = 0) => ({ col, slot, start, end });
    expect(nearestFreeColumn(2, span, [at(2, 630, 700)])).toBe(1);
    expect(nearestFreeColumn(2, span, [at(2, 630, 700), at(1, 630, 700)])).toBe(3);
    expect(nearestFreeColumn(0, span, [at(0, 500, 700, 1)])).toBe(1); // any slot takes the column
    expect(nearestFreeColumn(1, span, [at(1, 660, 700)])).toBe(1);
    expect(nearestFreeColumn(-3.4, span, [])).toBe(0);
  });
});

describe("slots (V3.4 T69)", () => {
  const at = (col: number, slot: number, start: number, end: number): Occupant => ({ col, slot, start, end });
  const line = (col: number, slot: number) => [at(col, slot, 600, 660)];
  const nearest = (first: number) => () => slotsNear(first);

  test("a row's parts: straight, one; turned (a column or a slot apart), two at the bend", () => {
    const span = { startAbs: 600, endAbs: 720, startCol: 1, endCol: 1, startSlot: 0, endSlot: 0, turnMin: null };
    expect(partsOf(span)).toEqual([at(1, 0, 600, 720)]);
    expect(partsOf({ ...span, endSlot: 1, turnMin: 20 })).toEqual([at(1, 0, 600, 620), at(1, 1, 620, 720)]);
    expect(partsOf({ ...span, endCol: 3 })).toEqual([at(1, 0, 600, 660), at(3, 0, 660, 720)]);
  });

  test("slots nearest a slot, it first; on a tie, the left", () => {
    expect([slotsNear(0), slotsNear(1), slotsNear(-1)]).toEqual([[0, -1, 1], [1, 0, -1], [-1, 0, 1]]);
  });

  test("a column with nothing else in it: the centre, wherever the pointer (Q40)", () => {
    expect(landing(2, nearest(1), line, [at(2, 0, 500, 600), at(3, 0, 600, 660)])).toEqual({ col: 2, slot: 0 });
  });

  test("a shared column: the free slot first in the order (nearest the pointer, Q37 case 1)", () => {
    expect(landing(2, nearest(1), line, [at(2, 0, 630, 700)])).toEqual({ col: 2, slot: 1 });
    expect(landing(2, nearest(-1), line, [at(2, 0, 630, 700)])).toEqual({ col: 2, slot: -1 });
    expect(landing(2, nearest(1), line, [at(2, 0, 630, 700), at(2, 1, 600, 610)])).toEqual({ col: 2, slot: -1 });
  });

  test("a full column (three slots taken): the nearest column with room, left first (Q5)", () => {
    const full = [at(2, -1, 600, 700), at(2, 0, 600, 700), at(2, 1, 600, 700)];
    expect(landing(2, nearest(0), line, full)).toEqual({ col: 1, slot: 0 });
    expect(landing(0, nearest(0), line, [at(0, -1, 600, 700), at(0, 0, 600, 700), at(0, 1, 600, 700)])).toEqual({ col: 1, slot: 0 });
  });

  test("a side slot taken and the centre free: the centre, wherever the pointer (V3.4 T75 Q2)", () => {
    expect(landing(2, nearest(1), line, [at(2, -1, 600, 700)])).toEqual({ col: 2, slot: 0 });
    expect(landing(2, nearest(-1), line, [at(2, 1, 590, 640)])).toEqual({ col: 2, slot: 0 });
  });

  test("a join (V3.4 T65 Q110): its partner's slot first, even with the centre free", () => {
    expect(landing(2, nearest(-1), line, [at(2, 1, 600, 700)], false)).toEqual({ col: 2, slot: -1 });
  });

  test("Straighten (V3.4 T66 Q18; T75 Q3): the start's column, its centre when free, else the start's slot or its nearest free one, else the nearest column; times kept", () => {
    const turned = { startAbs: 600, endAbs: 720, startCol: 1, endCol: 3, startSlot: 1, endSlot: 0, turnMin: 30 };
    const straight = (col: number, slot: number) => ({ ...turned, startCol: col, endCol: col, startSlot: slot, endSlot: slot, turnMin: null });
    // The column otherwise empty: the centre, not the start's side slot (T75 Q3).
    expect(straightenSpan(turned, [at(3, 0, 600, 720)])).toEqual(straight(1, 0));
    // The centre taken after the bend: the start's own slot.
    expect(straightenSpan(turned, [at(1, 0, 680, 700)])).toEqual(straight(1, 1));
    // Something runs in the start's slot after the bend: the centre.
    expect(straightenSpan(turned, [at(1, 1, 680, 700)])).toEqual(straight(1, 0));
    // The start's column full: the nearest column with room, its centre.
    expect(straightenSpan(turned, [at(1, -1, 650, 700), at(1, 0, 650, 700), at(1, 1, 650, 700)])).toEqual(straight(0, 0));
  });

  test("every part must be free: a turned Line's end part blocks a slot only after its bend", () => {
    const make = (col: number, slot: number) => partsOf({ startAbs: 600, endAbs: 720, startCol: col, endCol: col, startSlot: slot, endSlot: slot, turnMin: null });
    expect(landing(1, nearest(0), make, [at(1, 0, 700, 800)])).toEqual({ col: 1, slot: -1 });
    expect(landing(1, nearest(0), make, [at(1, 0, 720, 800)])).toEqual({ col: 1, slot: 0 }); // touching only
  });

  describe("a new Line (V3.4 T73 Q2): two stations, two columns", () => {
    const aim = (col: number, slot = 0) => ({ col, order: nearest(slot) });
    const span = { start: 600, end: 720 }; // the bend in the middle, at 660
    const straight = (col: number, slot: number) => ({ startCol: col, endCol: col, startSlot: slot, endSlot: slot });

    test("one column: straight, landed as before (the whole span free)", () => {
      expect(newLineLanding(span, aim(2), aim(2), [])).toEqual(straight(2, 0));
      expect(newLineLanding(span, aim(2, 1), aim(2, -1), [at(2, 0, 700, 800)])).toEqual(straight(2, 1));
    });

    test("two columns, both free: each station in its own column's centre", () => {
      expect(newLineLanding(span, aim(1, 1), aim(3, -1), [])).toEqual({ startCol: 1, endCol: 3, startSlot: 0, endSlot: 0 });
    });

    test("each station needs only its own part free: the start's before the bend, the end's after it", () => {
      // Column 1 busy only after the bend, column 3 only before it: both still land where aimed, centred.
      expect(newLineLanding(span, aim(1), aim(3), [at(1, 0, 670, 800), at(3, 0, 500, 650)])).toEqual({ startCol: 1, endCol: 3, startSlot: 0, endSlot: 0 });
    });

    test("a blocked start takes its free slot nearest, else the nearest column with room; the end stays", () => {
      expect(newLineLanding(span, aim(1, 1), aim(3), [at(1, 0, 600, 640)])).toEqual({ startCol: 1, endCol: 3, startSlot: 1, endSlot: 0 });
      const full = [at(1, -1, 600, 640), at(1, 0, 600, 640), at(1, 1, 600, 640)];
      expect(newLineLanding(span, aim(1), aim(3), full)).toEqual({ startCol: 0, endCol: 3, startSlot: 0, endSlot: 0 });
    });

    test("a blocked end takes its free slot nearest, else the nearest column with room; the start stays", () => {
      expect(newLineLanding(span, aim(1), aim(3, -1), [at(3, 0, 680, 700)])).toEqual({ startCol: 1, endCol: 3, startSlot: 0, endSlot: -1 });
      const full = [at(3, -1, 680, 700), at(3, 0, 680, 700), at(3, 1, 680, 700)];
      expect(newLineLanding(span, aim(1), aim(3), full)).toEqual({ startCol: 1, endCol: 2, startSlot: 0, endSlot: 0 });
    });

    test("an end pushed back into its start's column: straight, landed as one Line there", () => {
      const full = [at(2, -1, 680, 700), at(2, 0, 680, 700), at(2, 1, 680, 700)];
      // Column 2 full after the bend: its nearest columns are 1 (left first, the start's) and 3.
      expect(newLineLanding(span, aim(1), aim(2), full)).toEqual(straight(1, 0));
    });

    test("a Dot: one station, as before, wherever the other point was", () => {
      expect(newLineLanding({ start: 600, end: 600 }, aim(1), aim(3), [])).toEqual(straight(1, 0));
    });
  });

  test("occupants: placed rows' parts with their slots; unplaced rows hold nothing", () => {
    const row = { start_col: 2, end_col: 2, turn_min: null, start_slot: 1, end_slot: 1 };
    expect(memberOccupants([{ ...row, offset_min: 60, duration_min: 30 }, { ...row, start_col: null, offset_min: 0, duration_min: 10 }])).toEqual([at(2, 1, 60, 90)]);
    const ao = { ...row, id: 1, start_at: "2026-01-01T00:00:00.000Z", end_at: "2026-01-01T01:00:00.000Z" } as never;
    expect(activityOccupants([ao]).map((o) => [o.col, o.slot, o.end - o.start])).toEqual([[2, 1, 60]]);
  });
});

describe("the main lane before a sub-lane (V3.4 T75 Q6 – Q8, Q12)", () => {
  /** A straight Line in one column and slot. */
  const line = (id: number, col: number, slot: number, startAbs: number, endAbs: number) => ({
    id,
    span: { startAbs, endAbs, startCol: col, endCol: col, startSlot: slot, endSlot: slot, turnMin: null },
  });
  const area = (col: number, start: number, end: number): Occupant => ({ col, slot: 0, start, end });
  const everywhere = [area(0, 0, 10_000), area(1, 0, 10_000), area(2, 0, 10_000), area(3, 0, 10_000), area(5, 0, 10_000)];

  test("a Line alone in a sub-lane moves to the centre: its slots only", () => {
    expect(mainLanePromotions([line(1, 2, -1, 600, 660)], everywhere)).toEqual([{ id: 1, startSlot: 0, endSlot: 0, turnMin: null }]);
  });

  test("beside a main lane it stays: a centre Line over its part, whole or in part", () => {
    expect(mainLanePromotions([line(1, 2, -1, 600, 660), line(2, 2, 0, 600, 660)], everywhere)).toEqual([]);
    expect(mainLanePromotions([line(1, 2, -1, 600, 660), line(2, 2, 0, 640, 700)], everywhere)).toEqual([]);
    // Touching only: the centre is free over its part.
    expect(mainLanePromotions([line(1, 2, -1, 600, 660), line(2, 2, 0, 660, 700)], everywhere)).toEqual([{ id: 1, startSlot: 0, endSlot: 0, turnMin: null }]);
  });

  test("two sub-lanes overlapping: the earlier start takes the centre, then the left; the other stays beside it (Q6)", () => {
    expect(mainLanePromotions([line(1, 2, 1, 600, 660), line(2, 2, -1, 630, 700)], everywhere).map((p) => p.id)).toEqual([1]);
    // A tie: a turned Line's end part from 600 (its bend) and a Line from 600; the left takes it.
    const turned = { id: 2, span: { startAbs: 540, endAbs: 660, startCol: 1, endCol: 2, startSlot: 0, endSlot: -1, turnMin: 60 } };
    expect(mainLanePromotions([line(1, 2, 1, 600, 650), turned], everywhere)).toEqual([{ id: 2, startSlot: 0, endSlot: 0, turnMin: 60 }]);
  });

  test("a fork (two Lines leaving one point, each beside the centre): neither, as a junction can't split (Q7)", () => {
    expect(mainLanePromotions([line(1, 2, 1, 600, 660), line(2, 2, -1, 600, 660)], everywhere)).toEqual([]);
  });

  test("a turned Line: each station by its own part (Q6)", () => {
    const turned = { id: 1, span: { startAbs: 600, endAbs: 720, startCol: 2, endCol: 3, startSlot: -1, endSlot: 1, turnMin: null } };
    // Column 3's centre is taken after the bend: only the start moves.
    expect(mainLanePromotions([turned, line(2, 3, 0, 650, 800)], everywhere)).toEqual([{ id: 1, startSlot: 0, endSlot: 1, turnMin: null }]);
    // One column, two side slots, both free: straight in the centre, its bend gone.
    const inOne = { id: 1, span: { ...turned.span, endCol: 2, turnMin: 20 } };
    expect(mainLanePromotions([inOne], everywhere)).toEqual([{ id: 1, startSlot: 0, endSlot: 0, turnMin: null }]);
  });

  test("a junction moves as one point: every member to the centre together, or none (Q7)", () => {
    const a = line(1, 2, -1, 600, 660);
    const b = line(2, 2, -1, 660, 720); // joined to a at 660
    expect(mainLanePromotions([a, b], everywhere).map((p) => p.id)).toEqual([1, 2]);
    // The centre taken over b's part: neither moves.
    expect(mainLanePromotions([a, b, line(3, 2, 0, 690, 700)], everywhere)).toEqual([]);
  });

  test("a Dot: as a drop lands it, beside a centre Line running through its minute, else the centre", () => {
    const dot = (id: number, slot: number) => line(id, 2, slot, 630, 630);
    expect(mainLanePromotions([dot(1, -1), line(2, 2, 0, 600, 660)], everywhere)).toEqual([]);
    expect(mainLanePromotions([dot(1, -1)], everywhere)).toEqual([{ id: 1, startSlot: 0, endSlot: 0, turnMin: null }]);
  });

  test("only what the change touched is looked at (Q8)", () => {
    const rows = [line(1, 2, -1, 600, 660), line(2, 5, 1, 600, 660)];
    expect(mainLanePromotions(rows, [area(2, 600, 660)]).map((p) => p.id)).toEqual([1]);
    expect(mainLanePromotions(rows, [area(2, 700, 800)])).toEqual([]);
  });
});

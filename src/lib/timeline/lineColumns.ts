/**
 * Station columns (V3.4 T62). Each activity stores the column of its start and end station;
 * nothing re-packs on its own. This module places rows that have no columns yet:
 *
 * - On the upgrade every row is unplaced, and the result is exactly the old per-frame packing:
 *   per calendar day, leftmost free column, the device's saved order first, touching ends
 *   sharing a column, an overnight activity keeping its start day's column.
 * - Later (an old import), placed rows stay pinned where they are and unplaced ones take the
 *   leftmost free column at their time.
 */
import type { ActivityObject, GroupTemplateMember } from "../models/types";
import { assignLanes, spansOverlap } from "./laneLayout";
import { segmentsForSpan, storedSpanAbs } from "./dayIndex";
import { utcIsoToLocalParts } from "./aoInterval";
import { resolveEndAt } from "./doing";
import { bendAbs, isStraight, type StationColumns, type StationSpan } from "./stationMoves";

/** One row's part in one lane band (a Home day, or the whole sandbox). */
export interface BandPart {
  id: number;
  uuid: string;
  startMinutes: number;
  endMinutes: number;
  /** The stored column of this part, or null when the row is not placed. */
  column: number | null;
  /** An unplaced row continuing from an earlier day keeps the column it got there. */
  carried?: number;
}

/** Saved order (old per-device lane preference) by uuid; undefined = none. */
export type PrefOf = (uuid: string) => number | undefined;

/** Columns for one band: placed parts stay put, the rest pack leftmost-free in saved order. */
export function packBand(parts: BandPart[], prefOf: PrefOf): Map<number, number> {
  const lanes = assignLanes(
    parts.map((p) => ({
      id: p.id,
      startMinutes: p.startMinutes,
      endMinutes: p.endMinutes,
      preferredLane: p.column == null ? prefOf(p.uuid) : undefined,
      fixedLane: p.column ?? p.carried,
    })),
  );
  return new Map(lanes.map((l) => [Number(l.id), l.lane]));
}

/** A placed row's column on one day's part: the start station's where it starts, else the end's. */
function placedColumn(row: ActivityObject, startsHere: boolean): number | null {
  if (row.start_col == null) return null;
  return startsHere ? row.start_col : (row.end_col ?? row.start_col);
}

type DayPart = { row: ActivityObject; startMinutes: number; endMinutes: number; startsHere: boolean };

/** Every row's parts by local calendar day (a Doing row ends at `now`). */
function partsByDay(rows: ActivityObject[], now: Date): Map<string, DayPart[]> {
  const byDay = new Map<string, DayPart[]>();
  if (rows.length === 0) return byDay;
  const origin = rows.map((r) => utcIsoToLocalParts(r.start_at).date).sort()[0];
  for (const row of rows) {
    const stored = storedSpanAbs(row, origin, now);
    const startAbs = Math.min(stored.startAbs, stored.endAbs);
    const endAbs = Math.max(stored.startAbs, stored.endAbs);
    for (const seg of segmentsForSpan(origin, startAbs, endAbs)) {
      const list = byDay.get(seg.date) ?? [];
      list.push({ row, startMinutes: seg.startMinutes, endMinutes: seg.endMinutes, startsHere: !seg.openTop });
      byDay.set(seg.date, list);
    }
  }
  return byDay;
}

/**
 * Columns for Home's unplaced activities (`rows` in store order: start, then id). Days run in
 * order, so an overnight row's start day is packed before the day it continues into.
 */
export function placeActivities(rows: ActivityObject[], prefOf: PrefOf, now: Date = new Date()): Map<number, number> {
  const placed = new Map<number, number>();
  const byDay = partsByDay(rows, now);
  for (const day of [...byDay.keys()].sort()) {
    const parts = byDay.get(day) ?? [];
    const columns = packBand(
      parts.map((p) => ({
        id: p.row.id,
        uuid: p.row.uuid,
        startMinutes: p.startMinutes,
        endMinutes: p.endMinutes,
        column: placedColumn(p.row, p.startsHere),
        carried: p.startsHere ? undefined : placed.get(p.row.id),
      })),
      prefOf,
    );
    for (const p of parts) {
      if (p.row.start_col == null && p.startsHere) placed.set(p.row.id, columns.get(p.row.id) ?? 0);
    }
  }
  return placed;
}

/** Columns for unplaced group members; each group is one band from its Day 1 00:00. */
export function placeMembers(members: GroupTemplateMember[], prefOf: PrefOf): Map<number, number> {
  const placed = new Map<number, number>();
  const groups = new Map<number, GroupTemplateMember[]>();
  for (const m of members) groups.set(m.group_id, [...(groups.get(m.group_id) ?? []), m]);
  for (const list of groups.values()) {
    const columns = packBand(
      list.map((m) => ({
        id: m.id,
        uuid: m.uuid,
        startMinutes: m.offset_min,
        endMinutes: m.offset_min + m.duration_min,
        column: m.start_col,
      })),
      prefOf,
    );
    for (const m of list) if (m.start_col == null) placed.set(m.id, columns.get(m.id) ?? 0);
  }
  return placed;
}

/** One part of a placed row: the column and slot it holds over a time (V3.4 T69). */
export interface Occupant {
  col: number;
  slot: number;
  start: number;
  end: number;
}

/**
 * A row's parts: a straight Line holds one place for its whole span; a turned one its start's place
 * up to the bend and its end's after it.
 */
export function partsOf(span: StationSpan): Occupant[] {
  if (isStraight(span)) return [{ col: span.startCol, slot: span.startSlot, start: span.startAbs, end: span.endAbs }];
  const bend = bendAbs(span);
  return [
    { col: span.startCol, slot: span.startSlot, start: span.startAbs, end: bend },
    { col: span.endCol, slot: span.endSlot, start: bend, end: span.endAbs },
  ];
}

/**
 * The column a Line holds `minute` minutes after its start: the start station's before the bend,
 * the end station's after it (the bend at `turn_min`, or the middle). Null when not placed.
 */
export function columnAtMinute(
  row: Pick<ActivityObject, "start_col" | "end_col" | "turn_min">,
  minute: number,
  duration: number,
): number | null {
  if (row.start_col == null) return null;
  const end = row.end_col ?? row.start_col;
  return minute < (row.turn_min ?? duration / 2) ? row.start_col : end;
}

/** An activity's span in minutes since the epoch (a Doing row ends at `now`). */
export function epochSpan(start_at: string, end_at: string, now: Date = new Date()): { start: number; end: number } {
  const a = Date.parse(start_at) / 60_000;
  const b = Date.parse(resolveEndAt(end_at, now)) / 60_000;
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

type Placed = Pick<ActivityObject, "start_col" | "end_col" | "turn_min" | "start_slot" | "end_slot">;

/** A placed row's stations over `span`; null when not placed. */
function placedSpan(row: Placed, span: { start: number; end: number }): StationSpan | null {
  if (row.start_col == null) return null;
  return {
    startAbs: span.start,
    endAbs: span.end,
    startCol: row.start_col,
    endCol: row.end_col ?? row.start_col,
    startSlot: row.start_slot,
    endSlot: row.end_slot,
    turnMin: row.turn_min,
  };
}

/** A placed row's parts over `span`; none when not placed. */
function rowParts(row: Placed, span: { start: number; end: number }): Occupant[] {
  const s = placedSpan(row, span);
  return s ? partsOf(s) : [];
}

/** Placed activities as occupants (epoch minutes), for placing a new one among them. */
export function activityOccupants(rows: ActivityObject[], now: Date = new Date()): Occupant[] {
  return rows.flatMap((r) => rowParts(r, epochSpan(r.start_at, r.end_at, now)));
}

/** Placed members as occupants (offset minutes). */
export function memberOccupants(rows: (Placed & Pick<GroupTemplateMember, "offset_min" | "duration_min">)[]): Occupant[] {
  return rows.flatMap((m) => rowParts(m, { start: m.offset_min, end: m.offset_min + m.duration_min }));
}

const overlaps = (a: Occupant, b: Occupant) => spansOverlap(a.start, a.end, b.start, b.end);

/**
 * The free column nearest `desired` for `span`, for a row placed without a column aimed at (a
 * template stamp, a pomodoro): a column is taken when any part in it overlaps in time (touching ends
 * don't). On a tie the left one wins.
 */
export function nearestFreeColumn(desired: number, span: { start: number; end: number }, others: Occupant[]): number {
  const want = Math.max(0, Math.round(desired));
  const taken = (col: number) => others.some((o) => o.col === col && spansOverlap(span.start, span.end, o.start, o.end));
  for (let d = 0; ; d++) {
    if (want - d >= 0 && !taken(want - d)) return want - d;
    if (!taken(want + d)) return want + d;
  }
}

/** The slots a column offers (V3.4 T69): left, the centre, right. */
export const SLOTS = [-1, 0, 1] as const;

/** The slots in order of nearness to `slot`, it first. */
export function slotsNear(slot: number): number[] {
  return [...SLOTS].sort((a, b) => Math.abs(a - slot) - Math.abs(b - slot) || a - b);
}

/** Where a Line may land in one column: the centre when free over its parts (unless `centre` is off; V3.4 T75 Q2), else the first free slot of `order`. */
function slotIn(col: number, order: number[], make: (col: number, slot: number) => Occupant[], others: Occupant[], centre = true): number | null {
  const parts = (slot: number) => make(col, slot);
  if (centre && parts(0).every((p) => p.col >= 0 && !others.some((q) => q.col === p.col && q.slot === 0 && overlaps(p, q)))) return 0;
  const free = order.find((slot) =>
    parts(slot).every((p) => p.col >= 0 && p.slot >= -1 && p.slot <= 1 && !others.some((q) => q.col === p.col && q.slot === p.slot && overlaps(p, q))),
  );
  return free ?? null;
}

/**
 * Where a Line aimed at column `aim` lands (V3.4 T69 Q4, Q5, Q40): that column's centre when no other
 * Line runs in the centre over its parts (a side slot taken counts not, V3.4 T75 Q2), else the free
 * slot first in `order(col)` (the caller's: nearest the
 * pointer); a column with no free slot sends it to the nearest column with room, left first on a tie.
 * `make(col, slot)` gives the parts that must be free there.
 */
export function landing(
  aim: number,
  order: (col: number) => number[],
  make: (col: number, slot: number) => Occupant[],
  others: Occupant[],
  /** False for a join (V3.4 T65 Q110): the partner's slot first, even when nothing else runs there. */
  centreWhenAlone = true,
): { col: number; slot: number } {
  const want = Math.max(0, Math.round(aim));
  for (let d = 0; d < 1000; d++) {
    for (const col of d === 0 ? [want] : [want - d, want + d]) {
      const slot = col < 0 ? null : slotIn(col, order(col), make, others, centreWhenAlone || col !== want);
      if (slot != null) return { col, slot };
    }
  }
  return { col: want, slot: 0 };
}

/** A straight Line's columns: both stations in column `col`, slot `slot`. */
export const straightIn = (col: number, slot = 0) => ({ startCol: col, endCol: col, startSlot: slot, endSlot: slot });

/** A new Line's station as aimed: the column it was put in and that column's slots in the order to try. */
export interface StationAim {
  col: number;
  order: (col: number) => number[];
}

/** A station aimed at column `col` and slot `slot`: its slots nearest that one first (a store's order). */
export const aimAt = (col: number, slot = 0): StationAim => ({ col, order: () => slotsNear(slot) });

/**
 * Where a new Line lands (V3.4 T73 Q2). Aimed at one column (or a Dot): straight, by `landing` with
 * its whole span free, as before. Aimed at two: as two station drops, the start by `landing` with its
 * part free (start to the bend, the middle), then the end with its part (bend to end); the two parts
 * only touch at the bend, so neither blocks the other. An end pushed back into its start's column
 * makes the Line straight, landed as one there.
 */
export function newLineLanding(
  span: { start: number; end: number },
  start: StationAim,
  end: StationAim,
  others: Occupant[],
): { startCol: number; endCol: number; startSlot: number; endSlot: number } {
  const straight = () => {
    const at = landing(start.col, start.order, (col, slot) => [{ col, slot, ...span }], others);
    return straightIn(at.col, at.slot);
  };
  if (span.end <= span.start || Math.round(start.col) === Math.round(end.col)) return straight();
  const bend = bendAbs({ startAbs: span.start, endAbs: span.end, turnMin: null });
  const s = landing(start.col, start.order, (col, slot) => [{ col, slot, start: span.start, end: bend }], others);
  const e = landing(end.col, end.order, (col, slot) => [{ col, slot, start: bend, end: span.end }], others);
  if (e.col === s.col) return straight();
  return { startCol: s.col, endCol: e.col, startSlot: s.slot, endSlot: e.slot };
}

/**
 * Where a Line put between two stations lands (V3.4 T80 Q12): each end in its neighbour's own column
 * and slot, which comes first as in a join, the centre no better than another (CP-33), so the Line
 * joins both. Ends in one place: straight; else each with its part to the bend, the middle, free.
 */
export function joinedLanding(
  span: { start: number; end: number },
  start: { col: number; slot: number },
  end: { col: number; slot: number },
  others: Occupant[],
): StationColumns {
  const land = (at: { col: number; slot: number }, from: number, to: number) =>
    landing(at.col, () => slotsNear(at.slot), (col, slot) => [{ col, slot, start: from, end: to }], others, false);
  if (start.col === end.col && start.slot === end.slot) {
    const at = land(start, span.start, span.end);
    return straightIn(at.col, at.slot);
  }
  const bend = bendAbs({ startAbs: span.start, endAbs: span.end, turnMin: null });
  const s = land(start, span.start, bend);
  const e = land(end, bend, span.end);
  return { startCol: s.col, endCol: e.col, startSlot: s.slot, endSlot: e.slot };
}

/**
 * Straighten (V3.4 T66 Q5, Q18; T75 Q3): both stations to the start's column, its centre when the
 * whole span is free there, else the start's slot or its nearest free one, else the nearest column
 * with room; times kept.
 */
export function straightenSpan(span: StationSpan, others: Occupant[]): StationSpan {
  const make = (col: number, slot: number): Occupant[] => [{ col, slot, start: span.startAbs, end: span.endAbs }];
  const { col, slot } = landing(span.startCol, () => slotsNear(span.startSlot), make, others);
  return { ...span, startCol: col, endCol: col, startSlot: slot, endSlot: slot, turnMin: null };
}

/** A row's slots and bend after its side-slot stations took the centre (V3.4 T75). */
export interface Promotion {
  id: number;
  startSlot: number;
  endSlot: number;
  turnMin: number | null;
}

/** One part of a row with the station points it carries (`col@minute`): a straight row both, a turned row's part its own. */
interface Piece extends Occupant {
  id: number;
  stations: ("start" | "end")[];
  points: string[];
}

const pointKey = (col: number, minute: number) => `${col}@${Math.round(minute * 1000)}`;

function piecesOf(id: number, span: StationSpan): Piece[] {
  const parts = partsOf(span);
  const start = pointKey(span.startCol, span.startAbs);
  const end = pointKey(span.endCol, span.endAbs);
  if (parts.length === 1) return [{ ...parts[0], id, stations: ["start", "end"], points: [start, end] }];
  return [
    { ...parts[0], id, stations: ["start"], points: [start] },
    { ...parts[1], id, stations: ["end"], points: [end] },
  ];
}

/** The side-slot pieces joined to `p` at a station point, it included: a junction moves as one (Q7). */
function junctionOf(p: Piece, all: Piece[]): Piece[] {
  const group = [p];
  for (let i = 0; i < group.length; i++) {
    for (const q of all) {
      if (q.slot !== 0 && !group.includes(q) && q.points.some((k) => group[i].points.includes(k))) group.push(q);
    }
  }
  return group;
}

/** A group can't take the centre when two of its pieces run side by side, or the centre is taken over one. */
function blocked(group: Piece[], all: Piece[]): boolean {
  const sideBySide = group.some((a, i) => group.slice(i + 1).some((b) => a.col === b.col && overlaps(a, b)));
  return sideBySide || group.some((p) => all.some((q) => q.slot === 0 && q.col === p.col && overlaps(p, q)));
}

/**
 * The main lane before a sub-lane (V3.4 T75 Q6 – Q8): each station in a side slot whose part runs
 * where `area` is (the parts a change freed or took) moves to its column's centre when the centre is
 * free over that part, as a drop lands; only its slot changes. A junction moves as one point, or not
 * at all. Overlapping candidates go by the earlier start, then the left. A promotion fills a centre
 * and frees none, so nothing chains. A Line left in one column and one slot is straight again.
 */
export function mainLanePromotions(rows: { id: number; span: StationSpan }[], area: Occupant[]): Promotion[] {
  const all = rows.flatMap((r) => piecesOf(r.id, r.span));
  const inArea = (p: Occupant) => area.some((a) => a.col === p.col && p.start <= a.end && a.start <= p.end);
  const candidates = all.filter((p) => p.slot !== 0 && inArea(p)).sort((a, b) => a.start - b.start || a.slot - b.slot);
  const moved = new Set<number>();
  for (const p of candidates) {
    if (p.slot === 0) continue; // moved with an earlier junction
    const group = junctionOf(p, all);
    if (blocked(group, all)) continue;
    for (const q of group) {
      q.slot = 0;
      moved.add(q.id);
    }
  }
  return rows.filter((r) => moved.has(r.id)).map(({ id, span }) => {
    const mine = all.filter((p) => p.id === id);
    const startSlot = mine.find((p) => p.stations.includes("start"))?.slot ?? span.startSlot;
    const endSlot = mine.find((p) => p.stations.includes("end"))?.slot ?? span.endSlot;
    const straight = span.startCol === span.endCol && startSlot === endSlot;
    return { id, startSlot, endSlot, turnMin: straight ? null : span.turnMin };
  });
}

/**
 * The rows that take the centre after a change (V3.4 T75), each as before and after: `rows` as the
 * canvas holds them after it, `changed` the changed rows as they were and are (null where none);
 * `spanOf` a row's time on the canvas. With `changed` every row: the whole canvas (the boot tidy, Q12).
 */
export function promotedRows<R extends Placed & { id: number }>(
  rows: R[],
  changed: (R | null)[],
  spanOf: (row: R) => { start: number; end: number },
): { before: R; after: R }[] {
  const area = changed.flatMap((r) => (r ? rowParts(r, spanOf(r)) : []));
  if (area.length === 0) return [];
  const placed = rows.flatMap((r) => {
    const span = placedSpan(r, spanOf(r));
    return span ? [{ id: r.id, span }] : [];
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return mainLanePromotions(placed, area).map((p) => {
    const before = byId.get(p.id) as R;
    return { before, after: { ...before, start_slot: p.startSlot, end_slot: p.endSlot, turn_min: p.turnMin } };
  });
}

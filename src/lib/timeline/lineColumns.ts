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

/** Another row's time and the columns it holds (both stations', so a turned row blocks both). */
export interface Occupant {
  start: number;
  end: number;
  columns: number[];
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

/** Placed activities as occupants (epoch minutes), for placing a new one among them. */
export function activityOccupants(rows: ActivityObject[], now: Date = new Date()): Occupant[] {
  return rows.flatMap((r) =>
    r.start_col == null ? [] : [{ ...epochSpan(r.start_at, r.end_at, now), columns: [r.start_col, r.end_col ?? r.start_col] }],
  );
}

/** Placed members as occupants (offset minutes). */
export function memberOccupants(
  rows: Pick<GroupTemplateMember, "offset_min" | "duration_min" | "start_col" | "end_col">[],
): Occupant[] {
  return rows.flatMap((m) =>
    m.start_col == null
      ? []
      : [{ start: m.offset_min, end: m.offset_min + m.duration_min, columns: [m.start_col, m.end_col ?? m.start_col] }],
  );
}

/**
 * The free column nearest `desired` for `span` (Q15, Q16): a column is taken when an occupant
 * holding it overlaps in time (touching ends don't). On a tie the left one wins.
 */
export function nearestFreeColumn(desired: number, span: { start: number; end: number }, others: Occupant[]): number {
  const want = Math.max(0, Math.round(desired));
  const taken = (col: number) =>
    others.some((o) => o.columns.includes(col) && spansOverlap(span.start, span.end, o.start, o.end));
  for (let d = 0; ; d++) {
    if (want - d >= 0 && !taken(want - d)) return want - d;
    if (!taken(want + d)) return want + d;
  }
}

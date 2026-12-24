/**
 * The ghosts of an empty stretch of time (V3.4 T80): which Lines would fill it. Pure: a canvas's
 * activities in, the ghosts out, in absolute minutes; the dots are drawn in `canvasKit/gapDots.ts`.
 *
 * A gap is time with nothing running in any column, up to now (Q1, Q4); a Dot splits it (Q3). Its
 * first ghost joins the stations either side of it. A second and third start at an earlier end or run
 * to a later start, so they overlap a little (Q17, Q18).
 */
import { partsOf, type Occupant } from "./lineColumns";
import type { StationSpan } from "./stationMoves";

/** An activity as the rule reads it: where its stations are, and their times as saved. */
export interface GapRow {
  id: number;
  span: StationSpan;
  startAt: string;
  endAt: string;
}

/** A station a ghost starts or ends at: an activity's, or now (no activity, no saved time). */
export interface GapStation {
  id: number | null;
  /** The station's saved time: a Line joins it only at the very same one (a Doing stops at odd seconds). */
  at: string | null;
  abs: number;
  col: number;
  slot: number;
}

/** An activity's station, with its saved time. */
type SavedStation = GapStation & { id: number; at: string };

export interface GapGhost {
  /** The same ghost keeps its key while now moves on. */
  key: string;
  /** The gap it belongs to. */
  gap: string;
  /** Fills its gap exactly; the gap's others overlap what is recorded. */
  first: boolean;
  from: SavedStation;
  to: GapStation;
}

/** The minimum in the list and between two stations on the canvas, minutes. */
const MIN_GAP_MIN = 5;
/** Ghosts in one gap (Q2). */
const MAX_GHOSTS = 3;
/** Times this near are one, minutes: the width of a join (`JUNCTION_EPS`). */
const EPS = 0.01;

interface Stretch {
  start: number;
  end: number;
  rows: GapRow[];
}

/** The time with something recorded, in order, with what is recorded there (a Dot: a stretch of no length). */
function stretches(rows: GapRow[]): Stretch[] {
  const out: Stretch[] = [];
  for (const row of [...rows].sort((a, b) => a.span.startAbs - b.span.startAbs)) {
    const last = out[out.length - 1];
    if (last && row.span.startAbs <= last.end + EPS) {
      last.end = Math.max(last.end, row.span.endAbs);
      last.rows.push(row);
    } else out.push({ start: row.span.startAbs, end: row.span.endAbs, rows: [row] });
  }
  return out;
}

const endOf = ({ id, span, endAt }: GapRow): SavedStation => ({ id, at: endAt, abs: span.endAbs, col: span.endCol, slot: span.endSlot });
const startOf = ({ id, span, startAt }: GapRow): SavedStation => ({ id, at: startAt, abs: span.startAbs, col: span.startCol, slot: span.startSlot });

/** One station per place: a junction counts once, by its centre before a side slot. */
function places(stations: SavedStation[]): SavedStation[] {
  const out: SavedStation[] = [];
  for (const s of [...stations].sort((a, b) => Math.abs(a.slot) - Math.abs(b.slot))) {
    if (!out.some((o) => o.col === s.col && Math.abs(o.abs - s.abs) <= EPS)) out.push(s);
  }
  return out;
}

interface Pair {
  from: SavedStation;
  to: GapStation;
  /** Minutes of it already recorded. */
  over: number;
}

/** Smallest overlap first, then the fewest columns apart, then the leftmost (Q2, Q17). */
function byRank(a: Pair, b: Pair): number {
  if (Math.abs(a.over - b.over) > EPS) return a.over - b.over;
  return Math.abs(a.from.col - a.to.col) - Math.abs(b.from.col - b.to.col) || a.from.col - b.from.col || a.to.col - b.to.col;
}

/** It would run along an activity in its column, beside it or over it (Q18). */
function runsAlong({ from, to }: Pair, recorded: Occupant[]): boolean {
  const mine = partsOf({ startAbs: from.abs, endAbs: to.abs, startCol: from.col, endCol: to.col, startSlot: from.slot, endSlot: to.slot, turnMin: null });
  return mine.some((p) => recorded.some((q) => q.col === p.col && q.start < p.end - EPS && p.start < q.end - EPS));
}

/** The gap after `before`, up to `after`, or to now when nothing follows. */
function ghostsBetween(before: Stretch, after: Stretch | undefined, now: number, limitMin: number, minToNow: number): GapGhost[] {
  const open = (after?.start ?? now) - before.end;
  const minimum = after ? MIN_GAP_MIN : minToNow;
  if (open <= 0 || open < minimum - EPS || open > limitMin + EPS) return [];
  // At least half of a ghost is empty time, and all of it fits the limit (Q17).
  const spare = Math.min(open, limitMin - open) + EPS;
  const ends = places(before.rows.map(endOf).filter((s) => before.end - s.abs <= spare));
  const starts = after ? places(after.rows.map(startOf).filter((s) => s.abs - after.start <= spare)) : null;
  const pairs = ends
    .flatMap((from) => (starts ?? [{ id: null, at: null, abs: now, col: from.col, slot: from.slot }]).map((to) => ({ from, to, over: to.abs - from.abs - open })))
    .filter((p) => p.over <= spare)
    .sort(byRank);
  const recorded = [...before.rows, ...(after?.rows ?? [])].flatMap((r) => partsOf(r.span));
  return pairs
    .filter((p, i) => i === 0 || !runsAlong(p, recorded))
    .slice(0, MAX_GHOSTS)
    .map(({ from, to }, i) => ({
      key: keyOf(from, to, i === 0),
      gap: String(before.end),
      first: i === 0,
      from,
      to,
    }));
}

const stationKey = (s: GapStation) => `${s.id}@${s.abs}/${s.col}.${s.slot}`;
const keyOf = (from: GapStation, to: GapStation, first: boolean) => `${stationKey(from)}>${to.id == null ? "now" : stationKey(to)}${first ? "*" : ""}`;

/**
 * A ghost with its stations where they are now: its own press may have moved one to another lane. A
 * station gone since (an untouched "untitled" discarded by the press) stays where the ghost showed it.
 */
export function whereNow(ghost: GapGhost, rows: GapRow[]): GapGhost {
  const here = <S extends GapStation>(s: S, stationOf: (row: GapRow) => SavedStation): S => {
    const row = rows.find((r) => r.id === s.id);
    const now = row && stationOf(row);
    return now?.at === s.at ? { ...s, col: now.col, slot: now.slot } : s;
  };
  const from = here(ghost.from, endOf);
  const to = ghost.to.id == null ? { ...ghost.to, col: from.col, slot: from.slot } : here(ghost.to, startOf);
  return { ...ghost, key: keyOf(from, to, ghost.first), from, to };
}

/** Only the canvas measures the gap to Now in pixels. A zero limit switches off both surfaces. */
export function gapGhosts(rows: GapRow[], now: number, limitMin: number, surface: "list" | "canvas" = "list"): GapGhost[] {
  if (limitMin <= 0) return [];
  const parts = stretches(rows.filter((r) => r.span.startAbs <= now));
  const minToNow = surface === "canvas" ? 0 : MIN_GAP_MIN;
  return parts.flatMap((before, i) => ghostsBetween(before, parts[i + 1], now, limitMin, minToNow));
}

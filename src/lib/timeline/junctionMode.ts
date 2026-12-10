// Junction mode (V3.4 T65 Q27a–Q64, Q85–Q88): a junction selected as a whole. A junction is the
// stations of two or more activities at one minute in one column, any roles (Q58, Q70; T69 Q36).
// With the mode on, ▲ / ▼, the keys and Now move every member's station at the point together: a
// Dot whole, a Line's start or end alone; nothing merges, and the move stops 5 minutes before any
// Line would be shorter than 5 minutes (Q40, Q51, Q88). Dragged, the junction's ring is a hinge (the
// point moves in time and column) and a member's body carries every member whole (Q38, Q39);
// each member keeps its slots and the group lands in the nearest column where all fit (Q85, Q86).
// Plain maths on the members' spans; the shell holds the results as one step (CP-31).
import { partsOf, type Occupant } from "./lineColumns";
import { placeStation, type StationKey, type StationSpan } from "./stationMoves";
import { holdLimit, stationTraits, type RowFacts } from "./stationTraits";

/** Where a junction is: its minute (absolute) and its column. */
export interface JunctionPoint {
  abs: number;
  col: number;
}

/** A row on the canvas as junction mode reads it. */
export interface JunctionRow extends RowFacts {
  id: number;
  span: StationSpan;
}

/** One member: its row and the station it has at the point. */
export interface JunctionMember extends JunctionRow {
  station: StationKey;
}

/** The shortest a Line may get in junction mode, minutes (Q40). */
const JUNCTION_MIN_LEN = 5;

const EPS = 0.01;
const isDot = (s: StationSpan) => Math.abs(s.endAbs - s.startAbs) < EPS;
const at = (abs: number, p: JunctionPoint) => Math.abs(abs - p.abs) < EPS;

/** The station a span has at the point, if any. */
export function stationAt(span: StationSpan, p: JunctionPoint): StationKey | null {
  if (isDot(span)) return at(span.startAbs, p) && span.startCol === p.col ? "dot" : null;
  if (at(span.startAbs, p) && span.startCol === p.col) return "start";
  if (at(span.endAbs, p) && span.endCol === p.col) return "end";
  return null;
}

/** Where a station is. */
export function pointOf(span: StationSpan, station: StationKey): JunctionPoint {
  return station === "end" ? { abs: span.endAbs, col: span.endCol } : { abs: span.startAbs, col: span.startCol };
}

/** Every row with a station at the point; a junction when two or more. */
export function membersAt(rows: JunctionRow[], p: JunctionPoint): JunctionMember[] {
  return rows.flatMap((r) => {
    const station = stationAt(r.span, p);
    return station ? [{ ...r, station }] : [];
  });
}

/** What the menus need to know of a selected station's junction (Q36, Q41, Q52, Q64). */
export interface JunctionFacts {
  /** The mode is on for this junction. */
  on: boolean;
  /** The toggle is greyed: a station whose time isn't free (a plan member's, a running Doing's end) is in it. */
  locked: boolean;
  /** Now is greyed: a start whose end is now (a running Doing's) is in it. */
  nowBlocked: boolean;
}

/** The row's end moves with the clock (a running Doing's). */
const endIsNow = (r: RowFacts) => stationTraits(r, "end").time === "now";

export function junctionFacts(members: JunctionMember[], on: boolean): JunctionFacts {
  return {
    on,
    locked: members.some((m) => stationTraits(m, m.station).time !== "free"),
    nowBlocked: members.some((m) => m.station === "start" && endIsNow(m)),
  };
}

/**
 * How far the point may move by `delta` minutes: inside the clock, and every Line kept at least
 * 5 minutes long (Q40), a running Doing's end counted as `now` (Q64). Returns the delta allowed,
 * 0 when it can't move that way.
 */
export function clampShift(members: JunctionMember[], delta: number, limits: { min: number; max: number; now?: number }): number {
  let lo = -Infinity;
  let hi = Infinity;
  for (const m of members) {
    const { startAbs, endAbs } = m.span;
    if (m.station === "dot") {
      lo = Math.max(lo, limits.min - startAbs);
      hi = Math.min(hi, limits.max - startAbs);
    } else if (m.station === "start") {
      // Never cross a held end (V3.4 T74 Q13): a now end at now; else the Line's own end.
      const latest = holdLimit(m, "start", endAbs, limits.now, JUNCTION_MIN_LEN) ?? endAbs - JUNCTION_MIN_LEN;
      lo = Math.max(lo, limits.min - startAbs);
      hi = Math.min(hi, latest - startAbs);
    } else {
      lo = Math.max(lo, startAbs + JUNCTION_MIN_LEN - endAbs);
      hi = Math.min(hi, limits.max - endAbs);
    }
  }
  const allowed = Math.min(hi, Math.max(lo, delta));
  // Already past a limit (a Line shorter than 5 minutes): never moves further the wrong way.
  return Math.sign(allowed) === Math.sign(delta) ? allowed : 0;
}

/** Each member after the point moves by `delta`: its station there, a Dot whole; bends as a drop's (Q6, Q7). */
export function shiftPoint(members: JunctionMember[], delta: number): { id: number; before: StationSpan; after: StationSpan }[] {
  return members.map((m) => {
    const s = m.span;
    if (m.station === "dot") return { id: m.id, before: s, after: { ...s, startAbs: s.startAbs + delta, endAbs: s.endAbs + delta } };
    const abs = (m.station === "start" ? s.startAbs : s.endAbs) + delta;
    return { id: m.id, before: s, after: placeStation(s, m.station, abs, m.station === "start" ? s.startCol : s.endCol) };
  });
}

/** One member after a group move. */
export type GroupMove = { id: number; before: StationSpan; after: StationSpan };

/**
 * A hinge (Q39, Q85, Q88): every member's station at the point to `point.abs + delta` in column
 * `col`, each in its own slot; a Dot whole. A column change turns each Line (bend in the middle, Q6).
 */
export function hingeTo(members: JunctionMember[], delta: number, col: number): GroupMove[] {
  return members.map((m) => {
    const s = m.span;
    if (m.station === "dot") {
      const t = s.startAbs + delta;
      return { id: m.id, before: s, after: { ...s, startAbs: t, endAbs: t, startCol: col, endCol: col } };
    }
    const abs = (m.station === "start" ? s.startAbs : s.endAbs) + delta;
    return { id: m.id, before: s, after: placeStation(s, m.station, abs, col) };
  });
}

/**
 * How far a carry may shift in time (Q38): inside the clock; a running Doing's start stays 5 minutes
 * before now, its end being now (Q64). 0 when it can't move that way.
 */
export function clampCarry(members: JunctionMember[], delta: number, limits: { min: number; max: number; now?: number }): number {
  let lo = -Infinity;
  let hi = Infinity;
  for (const m of members) {
    lo = Math.max(lo, limits.min - m.span.startAbs);
    if (endIsNow(m) && limits.now != null) hi = Math.min(hi, limits.now - JUNCTION_MIN_LEN - m.span.startAbs);
    else hi = Math.min(hi, limits.max - m.span.endAbs);
  }
  const allowed = Math.min(hi, Math.max(lo, delta));
  return Math.sign(allowed) === Math.sign(delta) ? allowed : 0;
}

/**
 * A carry (Q38, Q86): every member whole, by `delta` minutes and `cols` columns, its slots and bend
 * kept; a running Doing's end stays now (Q64).
 */
export function carryBy(members: JunctionMember[], delta: number, cols: number): GroupMove[] {
  return members.map((m) => {
    const s = m.span;
    const endAbs = endIsNow(m) ? s.endAbs : s.endAbs + delta;
    const after = { ...s, startAbs: s.startAbs + delta, endAbs, startCol: s.startCol + cols, endCol: s.endCol + cols };
    return { id: m.id, before: s, after };
  });
}

/**
 * What a group move must find free (Q85, Q86): a hinge, the part each member holds at the point; a
 * carry, every member's whole Line.
 */
export function groupParts(members: JunctionMember[], moves: GroupMove[], kind: "hinge" | "carry"): Occupant[] {
  return moves.flatMap((mv, i) => {
    const parts = partsOf(mv.after);
    if (kind === "carry") return parts;
    const station = members[i].station;
    if (station === "start") return [parts[0]];
    return station === "end" ? [parts[parts.length - 1]] : parts;
  });
}

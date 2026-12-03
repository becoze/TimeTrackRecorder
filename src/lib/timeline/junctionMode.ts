// Junction mode (V3.4 T65 Q27a–Q64, Q85–Q88): a junction selected as a whole. A junction is the
// stations of two or more activities at one minute in one column, any roles (Q58, Q70; T69 Q36).
// With the mode on, ▲ / ▼, the keys and Now move every member's station at the point together: a
// Dot whole, a Line's start or end alone; nothing merges, and the move stops 5 minutes before any
// Line would be shorter than 5 minutes (Q40, Q51, Q88). Plain maths on the members' spans; the
// shell holds the results as one step (CP-31).
import { placeStation, type StationKey, type StationSpan } from "./stationMoves";

/** Where a junction is: its minute (absolute) and its column. */
export interface JunctionPoint {
  abs: number;
  col: number;
}

/** A row on the canvas as junction mode reads it. */
export interface JunctionRow {
  id: number;
  span: StationSpan;
  /** A running Doing: its end is now (Q13). */
  running: boolean;
  /** A plan member: its times are the plan's (Q26). */
  timesLocked: boolean;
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
  /** The toggle is greyed: a plan member, or a running Doing's end, is in it. */
  locked: boolean;
  /** Now is greyed: a running Doing's start is in it, so its end is now. */
  nowBlocked: boolean;
}

export function junctionFacts(members: JunctionMember[], on: boolean): JunctionFacts {
  return {
    on,
    locked: members.some((m) => m.timesLocked || (m.running && m.station === "end")),
    nowBlocked: members.some((m) => m.running && m.station === "start"),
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
      const end = m.running && limits.now != null ? limits.now : endAbs;
      lo = Math.max(lo, limits.min - startAbs);
      hi = Math.min(hi, end - JUNCTION_MIN_LEN - startAbs);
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

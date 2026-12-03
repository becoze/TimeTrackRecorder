// The join picker (V3.4 T65 Q14, Q31, Q31a, Q94–Q106; design record "Join picker"): which stations a
// clicked station may join, where it lands, and the ghost Line that offers each. Two kinds: a chain
// (a start to an earlier end, an end to a later start; the 3 nearest) and same role (a start to an
// earlier start, an end to a later end; the 2 nearest); a Dot is both a start and an end. Within 6
// hours, any column. Plain maths; the shell draws the ghosts and holds the join.
import { partsOf, slotsNear, type Occupant } from "./lineColumns";
import { linePath, type Pt } from "./linePath";
import { placeStation, type StationKey, type StationSpan } from "./stationMoves";

export type JoinKind = "chain" | "same";

/** A row on the canvas as the picker reads it. */
export interface JoinRow {
  id: number;
  span: StationSpan;
  topic: string;
  /** A running Doing: its end is now (Q13). */
  running: boolean;
  /** A plan member: its times are the plan's (Q26). */
  timesLocked: boolean;
}

/** One offer: the partner's station, where the clicked station would land, and how far it moves. */
export interface JoinCandidate {
  id: number;
  topic: string;
  /** The partner's station there. */
  station: StationKey;
  abs: number;
  col: number;
  /** The clicked station's slot after the join (Q95). */
  slot: number;
  kind: JoinKind;
  /** Minutes the clicked station moves (Q105). */
  amount: number;
  /** The clicked row after the join; its bend as any move's (Q102). */
  after: StationSpan;
}

/** How far the picker looks, minutes, and how many it offers of each kind (Q94). */
const WINDOW_MIN = 6 * 60;
const COUNT: Record<JoinKind, number> = { chain: 3, same: 2 };

const isDot = (s: StationSpan) => Math.abs(s.endAbs - s.startAbs) < 0.01;

/** A row's stations: a Dot one, a Line its start and end. */
function stationsOf(r: JoinRow): { station: StationKey; abs: number; col: number; slot: number }[] {
  const s = r.span;
  if (isDot(s)) return [{ station: "dot", abs: s.startAbs, col: s.startCol, slot: s.startSlot }];
  return [
    { station: "start", abs: s.startAbs, col: s.startCol, slot: s.startSlot },
    { station: "end", abs: s.endAbs, col: s.endCol, slot: s.endSlot },
  ];
}

/** May this station open the picker (Q31): not in a junction, not a plan member's, not a running Doing's end. */
export function canPick(row: JoinRow, station: StationKey, inJunction: boolean): boolean {
  return !inJunction && !row.timesLocked && !(row.running && station === "end");
}

/**
 * The kind a partner station offers to the clicked one, or null: earlier for a start, later for an
 * end, either for a Dot; a chain meets the other role (a partner's Dot counts as a chain), same role
 * the same.
 */
function kindOf(clicked: StationKey, t: number, partner: StationKey, abs: number): JoinKind | null {
  const way = Math.sign(abs - t); // -1 earlier, 1 later
  const wanted = { start: [-1], end: [1], dot: [-1, 1] }[clicked];
  if (!wanted.includes(way)) return null;
  const sameRole: StationKey = way < 0 ? "start" : "end";
  return partner === sameRole ? "same" : "chain";
}

/** The part of a row a station holds: a start's first, an end's last, a Dot all. */
function heldParts(after: StationSpan, station: StationKey): Occupant[] {
  const parts = partsOf(after);
  if (station === "start") return [parts[0]];
  return station === "end" ? [parts[parts.length - 1]] : parts;
}

const clash = (p: Occupant, q: Occupant) => p.col === q.col && p.slot === q.slot && p.start < q.end && q.start < p.end;

/** The clicked row after joining the partner at `abs`, `col`: the partner's slot first, else the nearest free one (Q95); null when none is free. */
function joinedAt(row: JoinRow, station: StationKey, abs: number, col: number, partnerSlot: number, others: Occupant[]): { after: StationSpan; slot: number } | null {
  for (const slot of slotsNear(partnerSlot)) {
    const s = row.span;
    const after: StationSpan =
      station === "dot" ? { ...s, startAbs: abs, endAbs: abs, startCol: col, endCol: col, startSlot: slot, endSlot: slot } : placeStation(s, station, abs, col, slot);
    if (heldParts(after, station).every((p) => p.col >= 0 && !others.some((q) => clash(p, q)))) return { after, slot };
  }
  return null;
}

/**
 * The offers for a clicked station (Q94, Q95, Q103): within 6 hours, any column; never the row's own
 * other station, a station in a junction, a running Doing's end (Q31a), nor a column with no free
 * slot; the 3 nearest chains and the 2 nearest of the same role, nearest first.
 */
export function joinCandidates(
  row: JoinRow,
  station: StationKey,
  rows: JoinRow[],
  inJunction: (id: number, station: StationKey) => boolean,
  othersAt: (abs: number) => Occupant[],
): JoinCandidate[] {
  const t = station === "end" ? row.span.endAbs : row.span.startAbs;
  const offersOf = (r: JoinRow): JoinCandidate[] =>
    stationsOf(r).flatMap((p) => {
      const kind = kindOf(station, t, p.station, p.abs);
      const out = !kind || Math.abs(p.abs - t) > WINDOW_MIN || inJunction(r.id, p.station) || (r.running && p.station === "end");
      const joined = out ? null : joinedAt(row, station, p.abs, p.col, p.slot, othersAt(p.abs));
      return kind && joined ? [{ id: r.id, topic: r.topic, station: p.station, abs: p.abs, col: p.col, slot: joined.slot, kind, amount: p.abs - t, after: joined.after }] : [];
    });
  const found = rows.filter((r) => r.id !== row.id).flatMap(offersOf);
  const nearest = (kind: JoinKind) =>
    found
      .filter((c) => c.kind === kind)
      .sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount))
      .slice(0, COUNT[kind]);
  return [...nearest("chain"), ...nearest("same")].sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount));
}

/**
 * A ghost Line from the clicked station to where it would land (Q101): it turns into the candidate's
 * column right beside the clicked station, then runs straight; drawn from the clicked station out.
 */
export function ghostPath(from: Pt, to: Pt): Pt[] {
  if (to.y >= from.y) return linePath(from, to, from.y).points;
  return [...linePath(to, from, from.y).points].reverse();
}

// The join picker (V3.4 T65 Q14, Q31, Q31a, Q94–Q106; design record "Join picker"): which stations a
// clicked station may join, where it lands, and the ghost Line that offers each. Two kinds: a chain
// (a start to an earlier end, an end to a later start; the 3 nearest) and same role (a start to an
// earlier start, an end to a later end; the 2 nearest); a Dot is both a start and an end. Within 6
// hours, any column. A junction is one offer, landing in the centre first (V3.4 T76). Plain maths;
// the shell draws the ghosts and holds the join.
import { partsOf, slotsNear, type Occupant } from "./lineColumns";
import { linePath, type Pt } from "./linePath";
import { placeStation, type StationKey, type StationSpan } from "./stationMoves";
import { stationTraits, type RowFacts } from "./stationTraits";

export type JoinKind = "chain" | "same";

/** A row on the canvas as the picker reads it. */
export interface JoinRow extends RowFacts {
  id: number;
  span: StationSpan;
  topic: string;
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
  /** A junction's offer (V3.4 T76): how it would look after the join; the partner is one of its members. */
  junction?: JunctionOffer;
}

/** A junction as it will be after the join (V3.4 T76 Q6, Q11): each slot's stack, left to right, the ending one on top (a member's id; null the joined station); the tallest stack. */
export interface JunctionOffer {
  stacks: { slot: number; ids: (number | null)[] }[];
  most: number;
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

/** May this station open the picker (Q31): not in a junction, and its traits let it join (V3.4 T74 Q13). */
export function canPick(row: JoinRow, station: StationKey, inJunction: boolean): boolean {
  return !inJunction && stationTraits(row, station).join;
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

/** The clicked row after joining at `abs`, `col`: the first slot of `order` where its part is free (Q95; a junction's, V3.4 T76 Q5); null when none is. */
function joinedAt(row: JoinRow, station: StationKey, abs: number, col: number, order: number[], others: Occupant[]): { after: StationSpan; slot: number } | null {
  for (const slot of order) {
    const s = row.span;
    const after: StationSpan =
      station === "dot" ? { ...s, startAbs: abs, endAbs: abs, startCol: col, endCol: col, startSlot: slot, endSlot: slot } : placeStation(s, station, abs, col, slot);
    if (heldParts(after, station).every((p) => p.col >= 0 && !others.some((q) => clash(p, q)))) return { after, slot };
  }
  return null;
}

/** One station of a row, as the picker reads it. */
type Placed = ReturnType<typeof stationsOf>[number] & { row: JoinRow };

/** Stations at one minute in one column; two or more rows there make a junction (T65 Q58). */
interface Point {
  abs: number;
  col: number;
  members: Placed[];
}

/** Every station of the rows, grouped by where it is. */
function pointsOf(rows: JoinRow[]): Point[] {
  const points: Point[] = [];
  for (const r of rows)
    for (const p of stationsOf(r)) {
      const at = points.find((q) => q.col === p.col && Math.abs(q.abs - p.abs) < 0.01);
      if (at) at.members.push({ ...p, row: r });
      else points.push({ abs: p.abs, col: p.col, members: [{ ...p, row: r }] });
    }
  return points;
}

/** Where the clicked station comes from, as a side slot: -1 left of the column, 1 right (Q5). */
function sideOf(row: JoinRow, station: StationKey, col: number): number {
  const s = row.span;
  const [c, slot] = station === "end" ? [s.endCol, s.endSlot] : [s.startCol, s.startSlot];
  if (c !== col) return c < col ? -1 : 1;
  return slot > 0 ? 1 : -1;
}

/** Stacked in a slot, the ending one on top (T69 Q67 f). */
const ENDING: Record<StationKey, number> = { end: 2, dot: 1, start: 0 };

/** The junction after the join (Q6, Q11): each slot's stack, ending on top, the joined station (null) after a member of its role; the tallest stack. */
function junctionAfter(point: Point, station: StationKey, slot: number): JunctionOffer {
  const all = [...point.members.map((m) => ({ slot: m.slot, key: m.station, id: m.row.id as number | null })), { slot, key: station, id: null }];
  const slots = [...new Set(all.map((m) => m.slot))].sort((a, b) => a - b);
  const stacks = slots.map((sl) => ({ slot: sl, ids: all.filter((m) => m.slot === sl).sort((a, b) => ENDING[b.key] - ENDING[a.key]).map((m) => m.id) }));
  return { stacks, most: Math.max(...stacks.map((st) => st.ids.length)) };
}

/** A junction's one offer (V3.4 T76 Q3 – Q5): a chain when a member has the other role; only when every member may join; landing in the centre, else the side the clicked station comes from, else the other. */
function junctionCandidate(row: JoinRow, station: StationKey, t: number, point: Point, others: Occupant[]): JoinCandidate | null {
  const kinds = point.members.map((m) => ({ m, kind: kindOf(station, t, m.station, m.abs) }));
  const lead = kinds.find((k) => k.kind === "chain") ?? kinds[0];
  if (!lead.kind || Math.abs(point.abs - t) > WINDOW_MIN || !point.members.every((m) => stationTraits(m.row, m.station).join)) return null;
  const side = sideOf(row, station, point.col);
  const joined = joinedAt(row, station, point.abs, point.col, [0, side, -side], others);
  if (!joined) return null;
  const { m } = lead;
  return {
    id: m.row.id,
    topic: m.row.topic,
    station: m.station,
    abs: point.abs,
    col: point.col,
    slot: joined.slot,
    kind: lead.kind,
    amount: point.abs - t,
    after: joined.after,
    junction: junctionAfter(point, station, joined.slot),
  };
}

/** A lone station's offer (Q94, Q95): the partner's slot first. */
function stationCandidate(row: JoinRow, station: StationKey, t: number, p: Placed, others: (abs: number) => Occupant[]): JoinCandidate | null {
  const kind = kindOf(station, t, p.station, p.abs);
  if (!kind || Math.abs(p.abs - t) > WINDOW_MIN || !stationTraits(p.row, p.station).join) return null;
  const joined = joinedAt(row, station, p.abs, p.col, slotsNear(p.slot), others(p.abs));
  return joined ? { id: p.row.id, topic: p.row.topic, station: p.station, abs: p.abs, col: p.col, slot: joined.slot, kind, amount: p.abs - t, after: joined.after } : null;
}

/**
 * The offers for a clicked station (Q94, Q95, Q103): within 6 hours, any column; never the row's own
 * other station, one that may not join (a running Doing's end, Q31a; a plan member's, V3.4 T74 Q20),
 * nor a column with no free slot. A junction is one offer (V3.4 T76), never one that holds the
 * clicked row's other station. The 3 nearest chains and the 2 nearest of the same role, nearest first.
 */
export function joinCandidates(row: JoinRow, station: StationKey, rows: JoinRow[], othersAt: (abs: number) => Occupant[]): JoinCandidate[] {
  const t = station === "end" ? row.span.endAbs : row.span.startAbs;
  const found = pointsOf(rows)
    .filter((p) => !p.members.some((m) => m.row.id === row.id))
    .map((p) =>
      p.members.length > 1 ? junctionCandidate(row, station, t, p, othersAt(p.abs)) : stationCandidate(row, station, t, p.members[0], othersAt),
    )
    .filter((c): c is JoinCandidate => c != null);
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

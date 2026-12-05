// Sort (V3.4 T66; design record "Sort"; T66 Q2–Q25): tidy the activities in a scope into columns, only
// when asked. Units are what is already joined (stations at one minute in one column, any roles) and
// lone activities (Q15). Rows the Sort may not move are pinned: out of scope, or a Line crossing
// midnight (Q3); a unit with a pinned member stays in that member's column (Q14, Q25). The rest go
// longest first, ties in the current order (Q4, Q10), each into the leftmost column free over its whole
// span: a column is taken at a time if anything else runs there, in any slot (Q16), and stations of
// two units never share a minute in one column, since that would join them (Q12, Q15). Every Line is
// straightened into the centre slot; members of one unit that overlap sit side by side in slots, left to
// right (Q17, Q24). Plain maths; the shell holds the result as one step (CP-35).
import { partsOf } from "./lineColumns";
import { bendAbs, type StationSpan } from "./stationMoves";
import { isDot as dotSpan, StyleKit, straightIn } from "./styleKit";

/** A row as Sort reads it. */
export interface SortRow {
  id: number;
  span: StationSpan;
  /** Out of scope or overnight: it keeps its place, and others pack around it. */
  pinned: boolean;
}

export interface SortMove {
  id: number;
  before: StationSpan;
  after: StationSpan;
}

const EPS = 0.01;
const isDot = (s: StationSpan) => Math.abs(s.endAbs - s.startAbs) < EPS;

/** A row's stations: a Dot one, a Line its start and end. */
function stationsOf(s: StationSpan): { abs: number; col: number }[] {
  if (isDot(s)) return [{ abs: s.startAbs, col: s.startCol }];
  return [
    { abs: s.startAbs, col: s.startCol },
    { abs: s.endAbs, col: s.endCol },
  ];
}

/** The current left-to-right order (Q4): start column, then start time, then id. */
const currentOrder = (a: SortRow, b: SortRow) => a.span.startCol - b.span.startCol || a.span.startAbs - b.span.startAbs || a.id - b.id;

/** Units: rows joined at a junction, any roles (Q15); a lone row is its own. */
function unitsOf(rows: SortRow[]): SortRow[][] {
  const parent = new Map<number, number>(rows.map((r) => [r.id, r.id]));
  const find = (x: number): number => {
    let p = parent.get(x) ?? x;
    while (p !== (parent.get(p) ?? p)) p = parent.get(p) ?? p;
    return p;
  };
  const at = new Map<string, number>();
  for (const r of rows) {
    for (const st of stationsOf(r.span)) {
      const key = `${Math.round(st.abs * 100)}:${st.col}`;
      const other = at.get(key);
      if (other == null) at.set(key, r.id);
      else parent.set(find(r.id), find(other));
    }
  }
  const units = new Map<number, SortRow[]>();
  for (const r of rows) units.set(find(r.id), [...(units.get(find(r.id)) ?? []), r]);
  return [...units.values()];
}

/** Two members of one unit run alongside each other (open overlap; a Dot inside a Line, or two Dots at one minute). */
function alongside(a: StationSpan, b: StationSpan): boolean {
  if (isDot(a) && isDot(b)) return Math.abs(a.startAbs - b.startAbs) < EPS;
  return a.startAbs < b.endAbs - EPS && b.startAbs < a.endAbs - EPS;
}

/** A place in a column over some time, by the unit it belongs to. */
interface Taken {
  unit: number;
  col: number;
  start: number;
  end: number;
}

/** Another unit runs in this column over this time, touching included (Q12, Q15, Q16). */
const takenBy = (taken: Taken[], unit: number, col: number, s: StationSpan) =>
  taken.some((t) => t.unit !== unit && t.col === col && t.start <= s.endAbs + EPS && s.startAbs <= t.end + EPS);

/** A row straight in one column and slot, its bend gone. */
const straight = (s: StationSpan, col: number, slot: number): StationSpan => ({ ...s, startCol: col, endCol: col, startSlot: slot, endSlot: slot, turnMin: null });

/**
 * Each member's slot in its unit's column (Q17, Q24): members running alongside another sit side by
 * side, left to right in the current order; the rest in the centre. Members past three alongside
 * don't fit and leave the unit.
 */
function unitSlots(members: SortRow[]): { slots: Map<number, number>; out: SortRow[] } {
  const sorted = [...members].sort(currentOrder);
  const along = sorted.filter((m) => sorted.some((o) => o !== m && alongside(m.span, o.span)));
  const lanes = along.length === 2 ? [-1, 1] : [-1, 0, 1];
  const slots = new Map<number, number>();
  along.slice(0, 3).forEach((m, i) => slots.set(m.id, lanes[i]));
  for (const m of sorted) if (!along.includes(m)) slots.set(m.id, 0);
  return { slots, out: along.slice(3) };
}

/** A unit's span, first start to last end: its length decides the order (Q10). */
const unitLength = (u: SortRow[]) => Math.max(...u.map((r) => r.span.endAbs)) - Math.min(...u.map((r) => r.span.startAbs));

/** The column a pinned member anchors its unit to: the one its junction is in (Q14, Q25). */
function anchorColumn(unit: SortRow[]): number | null {
  const pinned = unit.filter((r) => r.pinned).sort((a, b) => a.span.startAbs - b.span.startAbs)[0];
  if (!pinned) return null;
  const others = unit.filter((r) => r !== pinned).flatMap((r) => stationsOf(r.span));
  const joint = stationsOf(pinned.span).find((st) => others.some((o) => Math.abs(o.abs - st.abs) < EPS && o.col === st.col));
  return joint?.col ?? pinned.span.startCol;
}

/** The members a unit can't hold in `col` (slots taken, or another unit there): they go on alone. */
function placeAnchored(unit: SortRow[], index: number, col: number, taken: Taken[], moves: Map<number, StationSpan>): SortRow[] {
  const free = unit.filter((r) => !r.pinned).sort(currentOrder);
  const held = unit.filter((r) => r.pinned).map((r) => r.span);
  const out: SortRow[] = [];
  for (const r of free) {
    const slot = [0, -1, 1].find((s) => {
      const at = straight(r.span, col, s);
      const besideOwn = held.some((h) => alongside(h, at) && h.startCol === col && h.startSlot === s);
      return !besideOwn && !takenBy(taken, index, col, at);
    });
    if (slot == null) {
      out.push(r);
      continue;
    }
    const at = straight(r.span, col, slot);
    moves.set(r.id, at);
    held.push(at);
    taken.push({ unit: index, col, start: at.startAbs, end: at.endAbs });
  }
  return out;
}

/** A free unit into the leftmost column where every member fits (Q16). */
function placeFree(unit: SortRow[], index: number, taken: Taken[], moves: Map<number, StationSpan>): SortRow[] {
  const { slots, out } = unitSlots(unit);
  const members = unit.filter((r) => !out.includes(r));
  let col = 0;
  while (members.some((r) => takenBy(taken, index, col, r.span))) col++;
  for (const r of members) {
    const at = straight(r.span, col, slots.get(r.id) ?? 0);
    moves.set(r.id, at);
    taken.push({ unit: index, col, start: at.startAbs, end: at.endAbs });
  }
  return out;
}

const sameSpan = (a: StationSpan, b: StationSpan) =>
  a.startCol === b.startCol && a.endCol === b.endCol && a.startSlot === b.startSlot && a.endSlot === b.endSlot && a.turnMin === b.turnMin;

/** Sort's moves: every row in scope that changes column, slot or bend; none when it's already tidy. */
export function sortColumns(rows: SortRow[]): SortMove[] {
  const units = unitsOf(rows);
  const taken: Taken[] = [];
  units.forEach((u, i) => {
    for (const r of u) if (r.pinned) for (const p of partsOf(r.span)) taken.push({ unit: i, col: p.col, start: p.start, end: p.end });
  });
  const moves = new Map<number, StationSpan>();
  let free: SortRow[][] = [];
  units.forEach((u, i) => {
    const col = anchorColumn(u);
    if (col == null) free.push(u);
    else free.push(...placeAnchored(u, i, col, taken, moves).map((r) => [r]));
  });
  let next = units.length;
  while (free.length > 0) {
    free = free.filter((u) => u.some((r) => !r.pinned)).sort((a, b) => unitLength(b) - unitLength(a) || currentOrder([...a].sort(currentOrder)[0], [...b].sort(currentOrder)[0]));
    const unit = free.shift();
    if (!unit) break;
    free.push(...placeFree(unit, next++, taken, moves).map((r) => [r]));
  }
  return rows.flatMap((r) => {
    const after = moves.get(r.id);
    return after && !sameSpan(r.span, after) ? [{ id: r.id, before: r.span, after }] : [];
  });
}

/** Keep and dodge, a Dot (V3.4 T67 Q13): its junction's column, else where it is if free, else the nearest free. */
function dodgeDot(k: StyleKit, r: SortRow): StationSpan {
  const t = r.span.startAbs;
  const here = r.span.startCol;
  return straightIn(r.span, k.fixed(r.id, "start") ?? (k.freeAt(here, t, r.id) ? here : (k.nearest(here, (c) => k.freeAt(c, t, r.id)) ?? 0)));
}

/**
 * Keep and dodge, a Line: kept when clear (its bend too, if still in the window); else its end moved to
 * the nearest column with a bend window; else its start; never a station a junction holds.
 */
function dodgeLine(k: StyleKit, r: SortRow): StationSpan {
  const { startAbs: a, endAbs: b } = r.span;
  const sFixed = k.fixed(r.id, "start");
  const eFixed = k.fixed(r.id, "end");
  const s = sFixed ?? r.span.startCol;
  const kept = eFixed ?? r.span.endCol;
  const win = k.window(s, kept, a, b, r.id);
  if (win) {
    const span = k.line(r.span, s, kept, win);
    const bend = bendAbs(r.span);
    return s !== kept && bend >= win.lo && bend <= win.hi ? { ...span, turnMin: r.span.turnMin } : span;
  }
  const e = eFixed ?? k.nearest(r.span.endCol, (c) => k.window(s, c, a, b, r.id) != null);
  const eWin = e == null ? null : k.window(s, e, a, b, r.id);
  if (e != null && eWin) return k.line(r.span, s, e, eWin);
  const endOf = (col: number) => eFixed ?? col;
  const c = sFixed == null ? k.nearest(r.span.startCol, (col) => k.window(col, endOf(col), a, b, r.id) != null) : undefined;
  const cWin = c == null ? null : k.window(c, endOf(c), a, b, r.id);
  if (c != null && cWin) return k.line(r.span, c, endOf(c), cWin);
  return { ...straightIn(r.span, s), endCol: endOf(s) };
}

/**
 * Keep and dodge (V3.4 T67 Q13; CP-36): a sort style that tidies collisions, not the day. Lines in start-
 * time order each keep their columns when clear (sub-lanes folded to the centre); a Line in another's
 * way moves its end to the nearest column with a bend window, else goes straight in the column nearest
 * its start that is clear for it. Few moves.
 */
export function keepAndDodge(rows: SortRow[]): SortMove[] {
  const k = new StyleKit(rows);
  for (const r of k.order()) k.commit(r.id, dotSpan(r.span) ? dodgeDot(k, r) : dodgeLine(k, r));
  return k.moves();
}

// The rules every Sort and Curve style shares (V3.4 T67 Q2, Q4, Q5, Q14, Q15; CP-36), as approved in the
// Curve styles playground. A junction (stations at one minute in one column, any roles) moves as one
// point: once a member places it, the rest keep its column, and until each is placed its run is held in
// that column. A column is taken at a minute when another row's part covers it, touching included, so no
// style joins rows or stacks Dots (T66 Q12); the only part a row may meet is a partner's, at the station
// they share. A run between a station and the bend is taken when another part overlaps it in time; a
// bend sits on a whole minute (`turn_min`). Every station lands in the centre slot (T69 Q11), except
// members alongside at a junction, which sit side by side in their old order (T66 Q17). Pinned rows stay.
import { partsOf } from "./lineColumns";
import type { StationSpan } from "./stationMoves";
import type { SortMove, SortRow } from "./sortColumns";

/** The widest column a style tries. */
const MAX_COL = 24;
const EPS = 0.001;
export const isDot = (s: StationSpan) => s.endAbs - s.startAbs < EPS;
const key = (abs: number, col: number) => `${Math.round(abs * 100)}:${col}`;
type Role = "start" | "end";

/** One part a row holds in a column: from a station (closed) to the bend or its other station. */
interface Part {
  id: number;
  col: number;
  start: number;
  end: number;
  /** The junction points the part touches: a partner there may meet it. */
  touches: string[];
}

/** A Line straight in one column, in the centre slot. */
export const straightIn = (s: StationSpan, col: number): StationSpan => ({ ...s, startCol: col, endCol: col, startSlot: 0, endSlot: 0, turnMin: null });

/** A row's stations with their role, minute and column. */
function stationsOf(s: StationSpan): [Role, number, number][] {
  if (isDot(s)) return [["start", s.startAbs, s.startCol]];
  return [
    ["start", s.startAbs, s.startCol],
    ["end", s.endAbs, s.endCol],
  ];
}

/**
 * A turn's bend inside `win` (Q14 Natural): null when the Line's middle is inside it; else the whole
 * minute after the start nearest the middle that is inside it, since `turn_min` is an integer.
 * Undefined when the window holds neither.
 */
function bendIn(start: number, end: number, win: { lo: number; hi: number }): number | null | undefined {
  const mid = (start + end) / 2;
  if (mid >= win.lo - EPS && mid <= win.hi + EPS) return null;
  const lo = Math.ceil(win.lo - start - EPS);
  const hi = Math.floor(win.hi - start + EPS);
  return lo <= hi ? Math.min(hi, Math.max(lo, Math.round(mid - start))) : undefined;
}

export class StyleKit {
  /** A junction point (its stations' first minute and column) → its column, once decided. */
  private readonly pointCol = new Map<string, number>();
  /** Which junction point each station sits on (only stations shared by two rows or more). */
  private readonly pointOf = new Map<string, string>();
  /** A junction point → its members. */
  private readonly members = new Map<string, number[]>();
  private parts: Part[] = [];
  readonly placed = new Map<number, StationSpan>();

  constructor(readonly rows: SortRow[]) {
    const at = new Map<string, { id: number; role: Role }[]>();
    for (const r of rows) {
      for (const [role, abs, col] of stationsOf(r.span)) at.set(key(abs, col), [...(at.get(key(abs, col)) ?? []), { id: r.id, role }]);
    }
    for (const [k, members] of at) {
      const ids = [...new Set(members.map((m) => m.id))];
      if (ids.length < 2) continue;
      this.members.set(k, ids);
      for (const m of members) this.pointOf.set(`${m.id}:${m.role}`, k);
    }
    for (const r of rows) if (r.pinned) this.commit(r.id, r.span);
  }

  /** The junction point a station sits on, if it shares one. */
  point(id: number, role: Role): string | undefined {
    return this.pointOf.get(`${id}:${role}`);
  }

  /** A station's decided column (its junction's), or undefined. */
  fixed(id: number, role: Role): number | undefined {
    const p = this.point(id, role);
    return p == null ? undefined : this.pointCol.get(p);
  }

  /** The parts in `col` row `id` must keep clear of: all but its own and a partner's at a station they share. */
  private others(col: number, id: number): Part[] {
    const mine = [this.point(id, "start"), this.point(id, "end")];
    return this.parts.filter((p) => p.col === col && p.id !== id && !p.touches.some((k) => mine.includes(k) && this.pointCol.get(k) === col));
  }

  /** A station of row `id` may stand in `col` at `t`. */
  freeAt(col: number, t: number, id: number): boolean {
    return !this.others(col, id).some((p) => p.start - EPS <= t && t <= p.end + EPS);
  }

  /** Row `id` may run in `col` the whole of [a, b], both ends stations. */
  clear(col: number, a: number, b: number, id: number): boolean {
    return this.freeAt(col, a, id) && this.freeAt(col, b, id) && !this.others(col, id).some((p) => p.start < b - EPS && p.end > a + EPS);
  }

  /**
   * Where the bend may sit for a Line from column `s` (at `start`) to `e` (at `end`): the start's column
   * clear from the start up to the bend, the end's from the bend to the end. Null when no moment works.
   */
  window(s: number, e: number, start: number, end: number, id: number): { lo: number; hi: number } | null {
    if (!this.freeAt(s, start, id) || !this.freeAt(e, end, id)) return null;
    if (s === e) return this.clear(s, start, end, id) ? { lo: start, hi: end } : null;
    const hi = Math.min(end, ...this.others(s, id).filter((p) => p.start > start + EPS).map((p) => p.start));
    const lo = Math.max(start, ...this.others(e, id).filter((p) => p.end < end - EPS).map((p) => p.end));
    const win = { lo, hi };
    return lo <= hi + EPS && bendIn(start, end, win) !== undefined ? win : null;
  }

  /** The leftmost column where `ok` holds. */
  leftmost(ok: (col: number) => boolean): number | undefined {
    for (let c = 0; c <= MAX_COL; c++) if (ok(c)) return c;
    return undefined;
  }

  /** Columns by distance from `from`, the left first on a tie. */
  nearest(from: number, ok: (col: number) => boolean): number | undefined {
    for (let d = 0; d <= MAX_COL; d++) for (const c of d === 0 ? [from] : [from - d, from + d]) if (c >= 0 && ok(c)) return c;
    return undefined;
  }

  /** A Line from column `s` to `e`, its bend Natural (Q14): the Line's middle, moved into `win` when outside it. */
  line(span: StationSpan, s: number, e: number, win: { lo: number; hi: number }): StationSpan {
    if (s === e) return straightIn(span, s);
    return { ...span, startCol: s, endCol: e, startSlot: 0, endSlot: 0, turnMin: bendIn(span.startAbs, span.endAbs, win) ?? null };
  }

  /** Places a row: its parts replace any it held, its junctions take their column, and their unplaced members hold their run there. */
  commit(id: number, span: StationSpan): void {
    this.placed.set(id, span);
    this.parts = this.parts.filter((p) => p.id !== id);
    const s = this.point(id, "start");
    const e = isDot(span) ? undefined : this.point(id, "end");
    const ps = partsOf(span);
    ps.forEach((p, i) => {
      const touches = ps.length === 1 ? [s, e] : [i === 0 ? s : e];
      this.parts.push({ id, col: p.col, start: p.start, end: p.end, touches: touches.filter((k): k is string => k != null) });
    });
    if (s != null) this.decide(s, span.startCol);
    if (e != null) this.decide(e, span.endCol);
  }

  /** A junction's column, decided once; each member not yet placed holds its run in that column until it is. */
  private decide(k: string, col: number): void {
    if (this.pointCol.has(k)) return;
    this.pointCol.set(k, col);
    for (const m of this.members.get(k) ?? []) {
      const r = this.rows.find((x) => x.id === m);
      if (!r || this.placed.has(m)) continue;
      this.parts.push({ id: m, col, start: r.span.startAbs, end: r.span.endAbs, touches: [k] });
    }
  }

  /** The rows a style places, in start-time order, ties in the current order (Q5, T66 Q4); pinned rows stay out. */
  order(): SortRow[] {
    return this.rows
      .filter((r) => !r.pinned)
      .sort((a, b) => a.span.startAbs - b.span.startAbs || a.span.startCol - b.span.startCol || a.id - b.id);
  }

  /** Members alongside at a junction (two starts or two ends) side by side, in their old slot order (Q2). */
  private slots(): void {
    const groups = new Map<string, { id: number; role: Role; old: number }[]>();
    for (const r of this.rows) {
      const s = this.placed.get(r.id);
      if (!s || r.pinned || isDot(s)) continue;
      for (const [role, abs, col, old] of [["start", s.startAbs, s.startCol, r.span.startSlot], ["end", s.endAbs, s.endCol, r.span.endSlot]] as const) {
        const k = `${key(abs, col)}:${role}`;
        groups.set(k, [...(groups.get(k) ?? []), { id: r.id, role, old }]);
      }
    }
    for (const members of groups.values()) if (members.length > 1) this.sideBySide(members);
  }

  private sideBySide(members: { id: number; role: Role; old: number }[]): void {
    const lanes = members.length === 2 ? [-1, 1] : [-1, 0, 1];
    members.sort((a, b) => a.old - b.old || a.id - b.id);
    members.forEach((m, i) => {
      const s = this.placed.get(m.id);
      if (!s) return;
      const slot = lanes[Math.min(i, lanes.length - 1)];
      // A straight Line keeps one slot along its run; a turned one moves only the station alongside.
      if (s.startCol === s.endCol) this.placed.set(m.id, { ...s, startSlot: slot, endSlot: slot });
      else this.placed.set(m.id, m.role === "start" ? { ...s, startSlot: slot } : { ...s, endSlot: slot });
    });
  }

  /** The style's moves: every placed row whose columns, slots or bend changed (CP-36). */
  moves(): SortMove[] {
    this.slots();
    return this.rows.flatMap((r) => {
      const after = this.placed.get(r.id);
      return after && !r.pinned && !sameSpan(r.span, after) ? [{ id: r.id, before: r.span, after }] : [];
    });
  }
}

export const sameSpan = (a: StationSpan, b: StationSpan) =>
  a.startCol === b.startCol && a.endCol === b.endCol && a.startSlot === b.startSlot && a.endSlot === b.endSlot && a.turnMin === b.turnMin;

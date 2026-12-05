// Curve (V3.4 T67; CP-36): the three curve styles picked in the Curve styles playground (Q13), on the
// shared rules of `styleKit.ts`. Each places the Lines in scope in start-time order, every station in the
// centre slot, bends Natural (Q14); crossings allowed (Q15). Plain maths: the shell holds the moves as
// one step, like Sort.
import { isDot, sameSpan, StyleKit, straightIn } from "./styleKit";
import type { StationSpan } from "./stationMoves";
import type { SortMove, SortRow } from "./sortColumns";

/** A Dot: its junction's column, else the leftmost column free at its minute. */
function dotPlace(k: StyleKit, r: SortRow): StationSpan {
  return straightIn(r.span, k.fixed(r.id, "start") ?? k.leftmost((c) => k.freeAt(c, r.span.startAbs, r.id)) ?? 0);
}

/**
 * When a style's own pick fails: another end column with a bend window from the start's column,
 * leftmost; else the whole Line straight in the leftmost column clear for it (Straighten's way); else
 * straight where it was aimed (no place meets the rules).
 */
function fallback(k: StyleKit, r: SortRow, s: number): StationSpan {
  const { startAbs: a, endAbs: b } = r.span;
  const eFixed = k.fixed(r.id, "end");
  if (eFixed == null) {
    const e = k.leftmost((c) => k.window(s, c, a, b, r.id) != null);
    const win = e == null ? null : k.window(s, e, a, b, r.id);
    if (e != null && win) return k.line(r.span, s, e, win);
  }
  if (k.fixed(r.id, "start") == null) {
    const target = (col: number) => eFixed ?? col;
    const c = k.leftmost((col) => k.window(col, target(col), a, b, r.id) != null);
    const win = c == null ? null : k.window(c, target(c), a, b, r.id);
    if (c != null && win) return k.line(r.span, c, target(c), win);
  }
  return { ...straightIn(r.span, s), endCol: eFixed ?? s };
}

type Pick = (k: StyleKit, r: SortRow) => { s: number; e: number } | null;

/** Places every row in order by `pick`, after any rows `first` placed; Dots and fallbacks the same in each style. */
function place(rows: SortRow[], pick: Pick, first?: (k: StyleKit) => Set<number>): StyleKit {
  const k = new StyleKit(rows);
  const done = first?.(k) ?? new Set<number>();
  for (const r of k.order()) {
    if (done.has(r.id)) continue;
    if (isDot(r.span)) {
      k.commit(r.id, dotPlace(k, r));
      continue;
    }
    const got = pick(k, r);
    const win = got && k.window(got.s, got.e, r.span.startAbs, r.span.endAbs, r.id);
    if (got && win) k.commit(r.id, k.line(r.span, got.s, got.e, win));
    else k.commit(r.id, fallback(k, r, got?.s ?? k.fixed(r.id, "start") ?? k.leftmost((c) => k.freeAt(c, r.span.startAbs, r.id)) ?? 0));
  }
  return k;
}

/** Compact metro: the start and the end each take the leftmost column free at their own minute. */
const metroPick: Pick = (k, r) => ({
  s: k.fixed(r.id, "start") ?? k.leftmost((c) => k.freeAt(c, r.span.startAbs, r.id)) ?? 0,
  e: k.fixed(r.id, "end") ?? k.leftmost((c) => k.freeAt(c, r.span.endAbs, r.id)) ?? 0,
});

/** A · Compact metro (design record Q35, re-grilled): every station leftmost at its own minute; a Line turns when its ends differ. */
export function compactMetro(rows: SortRow[]): SortMove[] {
  return place(rows, metroPick).moves();
}

const widest = (spans: Map<number, StationSpan>) => Math.max(0, ...[...spans.values()].flatMap((s) => [s.startCol, s.endCol]));

/**
 * B · Turns that pay: Compact metro, then each turned Line in start-time order goes straight in its
 * start's or its end's column when that is clear and the day needs no more columns. A station in a
 * junction never moves, so a Line joined at that end keeps its turn.
 */
export function turnsThatPay(rows: SortRow[]): SortMove[] {
  const spans = new Map(rows.map((r) => [r.id, r.span]));
  for (const m of compactMetro(rows)) spans.set(m.id, m.after);
  const limit = widest(spans);
  const order = new StyleKit(rows).order();
  for (const r of order) {
    const sp = spans.get(r.id) ?? r.span;
    if (sp.startCol === sp.endCol) continue;
    const k = new StyleKit(rows.map((x) => ({ ...x, span: spans.get(x.id) ?? x.span, pinned: true })));
    for (const [col, moving] of [[sp.startCol, "end"], [sp.endCol, "start"]] as const) {
      if (k.point(r.id, moving) != null || !k.clear(col, sp.startAbs, sp.endAbs, r.id)) continue;
      spans.set(r.id, straightIn(sp, col));
      if (widest(spans) <= limit) break;
      spans.set(r.id, sp);
    }
  }
  return rows.flatMap((r) => {
    const after = spans.get(r.id) ?? r.span;
    return !r.pinned && !sameSpan(r.span, after) ? [{ id: r.id, before: r.span, after }] : [];
  });
}

/** A trunk: a Line this long or longer (Trunks and branches). */
const TRUNK_MIN = 120;

/** Trunks first, longest first, each straight in the leftmost column clear for its span (a junction's once decided). */
function placeTrunks(k: StyleKit): Set<number> {
  const length = (r: SortRow) => r.span.endAbs - r.span.startAbs;
  const trunks = k
    .order()
    .filter((r) => length(r) >= TRUNK_MIN)
    .sort((a, b) => length(b) - length(a) || a.span.startAbs - b.span.startAbs);
  const done = new Set<number>();
  for (const r of trunks) {
    const { startAbs: a, endAbs: b } = r.span;
    // A trunk joined at both ends stays straight only if both junctions are in one column.
    const fs = k.fixed(r.id, "start");
    const fe = k.fixed(r.id, "end");
    const c = k.leftmost((col) => (fs == null || col === fs) && (fe == null || col === fe) && k.clear(col, a, b, r.id));
    if (c == null) continue; // left for the metro pass
    k.commit(r.id, straightIn(r.span, c));
    done.add(r.id);
  }
  return done;
}

/** D · Trunks and branches: Lines of two hours or more first, straight and leftmost; the rest by Compact metro around them. */
export function trunksAndBranches(rows: SortRow[]): SortMove[] {
  return place(rows, metroPick, placeTrunks).moves();
}

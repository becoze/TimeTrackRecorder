/**
 * A flat list's order (V3.4 T55; the Library's Templates and Groups): where a dragged row would
 * drop, the order a move or an arrow key makes, and the rows re-sorted after the write. The tag
 * tree has its own rules (`lib/categories/drag.ts`), with parents.
 */

/** Drop before that row, or at the end (null). */
export type FlatSlot = { beforeId: number | null };

/** A row's vertical band on screen. */
export type RowBand = { id: number; top: number; bottom: number };

export function flatSlotEq(a: FlatSlot, b: FlatSlot): boolean {
  return a.beforeId === b.beforeId;
}

/** Where the mover sits now: before the row after it. */
export function flatSlotOf(ids: number[], moverId: number): FlatSlot {
  const at = ids.indexOf(moverId);
  return { beforeId: at >= 0 && at < ids.length - 1 ? ids[at + 1] : null };
}

/** The pointer at `y` drops before the first other row whose middle is below it, else at the end. */
export function flatSlotAt(rows: RowBand[], moverId: number, y: number): FlatSlot {
  const next = rows.find((r) => r.id !== moverId && y < (r.top + r.bottom) / 2);
  return { beforeId: next?.id ?? null };
}

/** The order with the mover taken out and put back before `beforeId` (null = last). */
export function moveInOrder(ids: number[], moverId: number, beforeId: number | null): number[] {
  const rest = ids.filter((id) => id !== moverId);
  const at = beforeId != null ? rest.indexOf(beforeId) : -1;
  if (at >= 0) rest.splice(at, 0, moverId);
  else rest.push(moverId);
  return rest;
}

/** ↑ (-1) / ↓ (+1) on a row's grip: one place, or null at the list's edge. */
export function nudgeOrder(ids: number[], moverId: number, dir: 1 | -1): number[] | null {
  const at = ids.indexOf(moverId);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= ids.length) return null;
  const out = [...ids];
  [out[at], out[to]] = [out[to], out[at]];
  return out;
}

/** The rows after the write: each in `ids` takes its index + 1 and the stamp; sorted by it. */
export function withOrder<T extends { id: number; sort_order: number | null; updated_at: string }>(
  rows: T[],
  ids: number[],
  stamp: string,
): T[] {
  const position = new Map(ids.map((id, i) => [id, i + 1]));
  return rows
    .map((r) => {
      const sort_order = position.get(r.id);
      return sort_order === undefined ? r : { ...r, sort_order, updated_at: stamp };
    })
    .sort((a, b) => (a.sort_order ?? a.id) - (b.sort_order ?? b.id) || a.id - b.id);
}

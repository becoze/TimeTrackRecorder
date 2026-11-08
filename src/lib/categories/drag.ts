import type { Category } from "../models/types";
import {
  buildCategoryTree,
  canAttachAsChild,
  childrenOf,
  depthFromRoot,
  isDescendant,
  type CategoryTreeNode,
} from "./nest";
import { flatSlotAt, type RowBand } from "../layout/listOrder";

export type DropSlot = {
  parentId: number | null;
  beforeId: number | null;
};

export function slotEq(a: DropSlot, b: DropSlot): boolean {
  return a.parentId === b.parentId && a.beforeId === b.beforeId;
}

export function currentSlot(cats: Category[], id: number): DropSlot {
  const row = cats.find((c) => c.id === id);
  const parentId = row?.parent_id ?? null;
  const sibs = childrenOf(cats, parentId);
  const i = sibs.findIndex((c) => c.id === id);
  const next = i >= 0 ? sibs[i + 1] : undefined;
  return { parentId, beforeId: next?.id ?? null };
}

/** ↑ (-1) / ↓ (+1) on a tag's grip (V3.4 T55): one place among its siblings; null at an end. */
export function nudgeSlot(cats: Category[], id: number, dir: 1 | -1): DropSlot | null {
  const me = cats.find((c) => c.id === id);
  if (!me) return null;
  const parentId = me.parent_id ?? null;
  const siblings = cats
    .filter((c) => (c.parent_id ?? null) === parentId)
    .sort((a, b) => (a.sort_order ?? a.id) - (b.sort_order ?? b.id));
  const at = siblings.findIndex((c) => c.id === id);
  const to = at + dir;
  if (to < 0 || to >= siblings.length) return null;
  const before = dir < 0 ? siblings[to] : siblings[to + 1];
  return { parentId, beforeId: before?.id ?? null };
}

/** Same sibling rewrite as `moveCategory`, in memory. */
export function applyMoveInMemory(
  cats: Category[],
  moverId: number,
  parentId: number | null,
  beforeId: number | null,
): Category[] {
  if (parentId != null && !canAttachAsChild(cats, moverId, parentId)) {
    return cats;
  }
  const siblings = cats
    .filter((c) => c.id !== moverId && (c.parent_id ?? null) === parentId)
    .sort((a, b) => (a.sort_order ?? a.id) - (b.sort_order ?? b.id));
  const ids = siblings.map((c) => c.id);
  const at = beforeId != null ? ids.indexOf(beforeId) : -1;
  if (at >= 0) ids.splice(at, 0, moverId);
  else ids.push(moverId);
  const order = new Map(ids.map((id, i) => [id, i + 1]));
  return cats.map((c) => {
    if (c.id === moverId) {
      return { ...c, parent_id: parentId, sort_order: order.get(c.id) ?? 1 };
    }
    if ((c.parent_id ?? null) === parentId && order.has(c.id)) {
      return { ...c, sort_order: order.get(c.id) ?? c.sort_order };
    }
    return c;
  });
}

function flattenHidingChildren(
  nodes: CategoryTreeNode[],
  hideKidsOf: number | null,
): Category[] {
  const out: Category[] = [];
  const walk = (ns: CategoryTreeNode[]) => {
    for (const n of ns) {
      out.push(n.category);
      if (hideKidsOf == null || n.category.id !== hideKidsOf) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

export function listLegalSlots(cats: Category[], moverId: number): DropSlot[] {
  const out: DropSlot[] = [];
  const roots = childrenOf(cats, null).filter(
    (c) => c.id !== moverId && !isDescendant(cats, moverId, c.id),
  );
  for (const s of roots) out.push({ parentId: null, beforeId: s.id });
  out.push({ parentId: null, beforeId: null });

  for (const c of cats) {
    if (c.id === moverId) continue;
    if (isDescendant(cats, moverId, c.id)) continue;
    if (!canAttachAsChild(cats, moverId, c.id)) continue;
    const kids = childrenOf(cats, c.id).filter(
      (k) => k.id !== moverId && !isDescendant(cats, moverId, k.id),
    );
    for (const s of kids) out.push({ parentId: c.id, beforeId: s.id });
    out.push({ parentId: c.id, beforeId: null });
  }
  return out;
}

function slotDepth(cats: Category[], slot: DropSlot): number {
  if (slot.parentId == null) return 0;
  return depthFromRoot(cats, slot.parentId) + 1;
}

function previewIndex(
  cats: Category[],
  moverId: number,
  slot: DropSlot,
): number {
  const next = applyMoveInMemory(cats, moverId, slot.parentId, slot.beforeId);
  const flat = flattenHidingChildren(buildCategoryTree(next), moverId);
  const i = flat.findIndex((c) => c.id === moverId);
  return i < 0 ? 0 : i;
}

/** Nearest legal (parent, index) for a desired indent depth and flatten index. */
export function pickLegalSlot(
  cats: Category[],
  moverId: number,
  desiredDepth: number,
  desiredIndex: number,
): DropSlot {
  const slots = listLegalSlots(cats, moverId);
  const fallback = currentSlot(cats, moverId);
  if (slots.length === 0) return fallback;

  const scored = slots.map((slot) => ({
    slot,
    depth: slotDepth(cats, slot),
    index: previewIndex(cats, moverId, slot),
  }));
  const depths = [...new Set(scored.map((s) => s.depth))];
  const nearestDepth = depths.reduce(
    (best, d) => (Math.abs(d - desiredDepth) < Math.abs(best - desiredDepth) ? d : best),
    depths[0],
  );
  const atDepth = scored.filter((s) => s.depth === nearestDepth);
  return atDepth.reduce((best, s) =>
    Math.abs(s.index - desiredIndex) < Math.abs(best.index - desiredIndex)
      ? s
      : best,
  ).slot;
}

export function snapToLegalSlot(
  cats: Category[],
  moverId: number,
  desired: DropSlot,
): DropSlot {
  const slots = listLegalSlots(cats, moverId);
  if (slots.some((s) => slotEq(s, desired))) return desired;
  return pickLegalSlot(
    cats,
    moverId,
    slotDepth(cats, desired),
    previewIndex(cats, moverId, desired),
  );
}

function sibsForMove(
  cats: Category[],
  parentId: number | null,
  moverId: number,
): Category[] {
  return childrenOf(cats, parentId).filter(
    (c) => c.id !== moverId && !isDescendant(cats, moverId, c.id),
  );
}

/** `id` itself, or its ancestor at `depth`. */
function ancestorAt(cats: Category[], id: number, depth: number): number {
  let cur = id;
  for (let d = depthFromRoot(cats, id); d > depth; d--) {
    cur = cats.find((c) => c.id === cur)?.parent_id ?? cur;
  }
  return cur;
}

/** Right under the row `aboveId`, at `depth`: its first child one level down, else after its ancestor there. */
function slotUnder(cats: Category[], moverId: number, aboveId: number, depth: number): DropSlot {
  if (depth > depthFromRoot(cats, aboveId)) {
    return { parentId: aboveId, beforeId: sibsForMove(cats, aboveId, moverId)[0]?.id ?? null };
  }
  const anchor = ancestorAt(cats, aboveId, depth);
  const parentId = cats.find((c) => c.id === anchor)?.parent_id ?? null;
  const sibs = sibsForMove(cats, parentId, moverId);
  const i = sibs.findIndex((c) => c.id === anchor);
  return { parentId, beforeId: sibs[i + 1]?.id ?? null };
}

export type DragSlotInput = {
  cats: Category[];
  moverId: number;
  /** The rows on screen, top to bottom (the mover's own is skipped). */
  rows: RowBand[];
  /** The pointer's height on screen. */
  y: number;
  /** Sideways pointer travel since the press. */
  dx: number;
  indentPx: number;
};

/**
 * Where a dragged tag would drop (V3.4 T55 Q7). Its height picks the gap between rows, as in a
 * flat list. Its level is where it started, one deeper for each indent dragged right and one
 * shallower for each indent left; kept between the level of the row below and one deeper than
 * the row above, then shallower until the parent can take it (three tiers at most).
 */
export function pickSlotFromDrag(input: DragSlotInput): DropSlot {
  const { cats, moverId } = input;
  const rows = input.rows.filter((r) => r.id !== moverId && !isDescendant(cats, moverId, r.id));
  const { beforeId } = flatSlotAt(rows, moverId, input.y);
  const gap = beforeId == null ? rows.length : rows.findIndex((r) => r.id === beforeId);
  const above = rows[gap - 1];
  if (!above) return snapToLegalSlot(cats, moverId, { parentId: null, beforeId });
  const steps = Math.trunc(input.dx / Math.max(16, input.indentPx));
  const floor = beforeId == null ? 0 : depthFromRoot(cats, beforeId);
  const ceiling = depthFromRoot(cats, above.id) + 1;
  let depth = Math.min(ceiling, Math.max(floor, depthFromRoot(cats, moverId) + steps));
  while (depth > 0 && !canAttachAsChild(cats, moverId, ancestorAt(cats, above.id, depth - 1))) depth--;
  return snapToLegalSlot(cats, moverId, slotUnder(cats, moverId, above.id, depth));
}

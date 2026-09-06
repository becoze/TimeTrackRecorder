import type { Category } from "../models/types";
import {
  buildCategoryTree,
  canAttachAsChild,
  childrenOf,
  depthFromRoot,
  isDescendant,
  type CategoryTreeNode,
} from "./nest";

export const CATEGORY_DRAG_THRESHOLD_PX = 6;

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

export function flattenHidingChildren(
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

export function slotDepth(cats: Category[], slot: DropSlot): number {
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
  const nearestDepth = depths.reduce((best, d) =>
    Math.abs(d - desiredDepth) < Math.abs(best - desiredDepth) ? d : best,
  );
  const atDepth = scored.filter((s) => s.depth === nearestDepth);
  return atDepth.reduce((best, s) =>
    Math.abs(s.index - desiredIndex) < Math.abs(best.index - desiredIndex)
      ? s
      : best,
  ).slot;
}

export function desiredDepthFromX(
  clientX: number,
  treeLeft: number,
  indentPx: number,
): number {
  const raw = Math.round((clientX - treeLeft) / Math.max(8, indentPx));
  return Math.max(0, Math.min(2, raw));
}

export function desiredIndexFromY(
  clientY: number,
  treeTop: number,
  rowH: number,
  count: number,
): number {
  if (count <= 1) return 0;
  const raw = Math.round((clientY - treeTop) / Math.max(8, rowH));
  return Math.max(0, Math.min(count - 1, raw));
}

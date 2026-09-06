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

export type RowBox = {
  id: number;
  depth: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type HitZone = "tree" | "chrome" | "outside";

export type PointerSlotInput = {
  cats: Category[];
  moverId: number;
  x: number;
  y: number;
  rows: RowBox[];
  expanded: (id: number) => boolean;
  indentPx: number;
  rowH: number;
  tree: { left: number; top: number; right: number; bottom: number };
  zone: HitZone;
};

type Rect = { left: number; top: number; right: number; bottom: number };

type Region = {
  rect: Rect;
  slot: DropSlot;
  priority: number;
  depth: number;
};

function contains(r: Rect, x: number, y: number): boolean {
  return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
}

function rectArea(r: Rect): number {
  return Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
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

export function firstChildSlot(
  cats: Category[],
  parentId: number,
  moverId: number,
): DropSlot {
  const kids = sibsForMove(cats, parentId, moverId);
  return { parentId, beforeId: kids[0]?.id ?? null };
}

function siblingSlot(
  cats: Category[],
  moverId: number,
  id: number,
  after: boolean,
): DropSlot {
  const row = cats.find((c) => c.id === id);
  const parentId = row?.parent_id ?? null;
  const sibs = sibsForMove(cats, parentId, moverId);
  const i = sibs.findIndex((c) => c.id === id);
  if (i < 0) return { parentId, beforeId: null };
  if (!after) return { parentId, beforeId: id };
  return { parentId, beforeId: sibs[i + 1]?.id ?? null };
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

/**
 * Invisible item-margin hit-test. Smallest / most specific region wins.
 * Regions never paint; caller draws ghost + insert line.
 */
export function pickSlotFromPointer(
  input: PointerSlotInput,
  last: DropSlot,
): DropSlot {
  if (input.zone === "chrome" || input.zone === "outside") return last;

  const { cats, moverId, x, y, tree } = input;
  const indent = Math.max(16, input.indentPx);
  const rowH = Math.max(8, input.rowH);
  const boxes = new Map(input.rows.map((r) => [r.id, r]));
  const moverBox = boxes.get(moverId);

  const visibleKids = (id: number): Category[] => {
    if (!input.expanded(id)) return [];
    return sibsForMove(cats, id, moverId).filter((c) => boxes.has(c.id));
  };

  const bottoms = new Map<number, number>();
  const blockBottom = (id: number): number => {
    const hit = bottoms.get(id);
    if (hit != null) return hit;
    const row = boxes.get(id);
    if (!row) return 0;
    let b = row.bottom;
    if (canAttachAsChild(cats, moverId, id)) {
      const kids = visibleKids(id);
      b =
        kids.length === 0
          ? row.bottom + rowH
          : Math.max(...kids.map((k) => blockBottom(k.id))) + rowH;
    }
    bottoms.set(id, b);
    return b;
  };

  const regions: Region[] = [];
  for (const row of input.rows) {
    if (row.id === moverId) continue;
    const nest = canAttachAsChild(cats, moverId, row.id);
    const after = y >= (row.top + row.bottom) / 2;
    regions.push({
      rect: {
        left: row.left,
        top: row.top,
        right: row.right,
        bottom: row.bottom,
      },
      slot: nest
        ? firstChildSlot(cats, row.id, moverId)
        : siblingSlot(cats, moverId, row.id, after),
      priority: 0,
      depth: row.depth,
    });

    if (nest) {
      const bandTop = row.bottom;
      const bandBot = blockBottom(row.id);
      if (bandBot > bandTop) {
        const kids = visibleKids(row.id);
        const lastKid = kids[kids.length - 1];
        const tailStart = lastKid ? blockBottom(lastKid.id) : bandTop;
        regions.push({
          rect: {
            left: row.left + indent,
            top: bandTop,
            right: tree.right,
            bottom: bandBot,
          },
          slot:
            !lastKid || y >= tailStart
              ? { parentId: row.id, beforeId: null }
              : firstChildSlot(cats, row.id, moverId),
          priority: 2,
          depth: row.depth,
        });
      }
    }

    const parentId = cats.find((c) => c.id === row.id)?.parent_id ?? null;
    const parentBox = parentId != null ? boxes.get(parentId) : undefined;
    const gutterLeft = parentBox?.left ?? tree.left;
    if (row.left > gutterLeft) {
      regions.push({
        rect: {
          left: gutterLeft,
          top: row.top,
          right: row.left,
          bottom: blockBottom(row.id),
        },
        slot: siblingSlot(cats, moverId, row.id, after),
        priority: 1,
        depth: row.depth,
      });
    }

    const sibs = sibsForMove(cats, parentId, moverId);
    const i = sibs.findIndex((s) => s.id === row.id);
    const next = i >= 0 ? sibs[i + 1] : undefined;
    const nextBox = next ? boxes.get(next.id) : undefined;
    const gapTop = blockBottom(row.id);
    if (next && nextBox && nextBox.top > gapTop) {
      regions.push({
        rect: {
          left: row.left,
          top: gapTop,
          right: tree.right,
          bottom: nextBox.top,
        },
        slot: { parentId, beforeId: next.id },
        priority: 1,
        depth: row.depth,
      });
    }
  }

  const hits = regions.filter(
    (r) => rectArea(r.rect) > 0 && contains(r.rect, x, y),
  );
  if (hits.length > 0) {
    hits.sort(
      (a, b) =>
        a.priority - b.priority ||
        rectArea(a.rect) - rectArea(b.rect) ||
        b.depth - a.depth,
    );
    return snapToLegalSlot(cats, moverId, hits[0].slot);
  }

  if (moverBox && contains(moverBox, x, y)) return last;

  const roots = sibsForMove(cats, null, moverId);
  if (roots.length === 0) {
    return snapToLegalSlot(cats, moverId, { parentId: null, beforeId: null });
  }
  const first = boxes.get(roots[0].id);
  const lastRoot = roots[roots.length - 1];
  if (first && y < first.top) {
    return snapToLegalSlot(cats, moverId, {
      parentId: null,
      beforeId: roots[0].id,
    });
  }
  if (y >= blockBottom(lastRoot.id)) {
    return snapToLegalSlot(cats, moverId, { parentId: null, beforeId: null });
  }
  return last;
}

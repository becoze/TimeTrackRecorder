import type { Category } from "../models/types";

/** Deepest legal tier, counted from root = 0: grandchild (T17). */
export const MAX_CATEGORY_DEPTH = 2;

export function childrenOf(
  cats: Category[],
  parentId: number | null,
): Category[] {
  return cats
    .filter((c) => (c.parent_id ?? null) === parentId)
    .sort((a, b) => (a.sort_order ?? a.id) - (b.sort_order ?? b.id));
}

export function subtreeDepth(cats: Category[], id: number): number {
  const kids = childrenOf(cats, id);
  if (kids.length === 0) return 0;
  return 1 + Math.max(...kids.map((k) => subtreeDepth(cats, k.id)));
}

export function depthFromRoot(cats: Category[], id: number): number {
  let depth = 0;
  let cur = cats.find((c) => c.id === id);
  const seen = new Set<number>();
  while (cur?.parent_id != null) {
    if (seen.has(cur.id)) break;
    seen.add(cur.id);
    depth += 1;
    cur = cats.find((c) => c.id === cur!.parent_id);
  }
  return depth;
}

export function isDescendant(
  cats: Category[],
  ancestorId: number,
  maybeChildId: number,
): boolean {
  let cur = cats.find((c) => c.id === maybeChildId);
  const seen = new Set<number>();
  while (cur?.parent_id != null) {
    if (cur.parent_id === ancestorId) return true;
    if (seen.has(cur.id)) return false;
    seen.add(cur.id);
    cur = cats.find((c) => c.id === cur!.parent_id);
  }
  return false;
}

/** Become a child of target. Fourth tier is illegal. */
export function canAttachAsChild(
  cats: Category[],
  moverId: number,
  targetId: number,
): boolean {
  if (moverId === targetId) return false;
  if (isDescendant(cats, moverId, targetId)) return false;
  const cost =
    depthFromRoot(cats, targetId) + 1 + subtreeDepth(cats, moverId);
  return cost <= MAX_CATEGORY_DEPTH;
}

export function canLiftToRoot(cats: Category[], moverId: number): boolean {
  const row = cats.find((c) => c.id === moverId);
  if (!row || row.parent_id == null) return true;
  return subtreeDepth(cats, moverId) <= 2;
}

export type CategoryTreeNode = {
  category: Category;
  children: CategoryTreeNode[];
};

export function buildCategoryTree(cats: Category[]): CategoryTreeNode[] {
  const walk = (parentId: number | null): CategoryTreeNode[] =>
    childrenOf(cats, parentId).map((category) => ({
      category,
      children: walk(category.id),
    }));
  return walk(null);
}

export function flattenTree(
  nodes: CategoryTreeNode[],
  depth = 0,
): { category: Category; depth: number }[] {
  const out: { category: Category; depth: number }[] = [];
  for (const n of nodes) {
    out.push({ category: n.category, depth });
    out.push(...flattenTree(n.children, depth + 1));
  }
  return out;
}

export function descendantIds(cats: Category[], id: number): number[] {
  const out: number[] = [];
  const walk = (pid: number) => {
    for (const c of childrenOf(cats, pid)) {
      out.push(c.id);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

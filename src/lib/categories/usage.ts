import type { CategoryTreeNode } from "./nest";

interface Tagged {
  id: number;
  category_ids: number[];
}

/**
 * How many rows use each tag: `own` = rows with the tag, `family` = rows with the tag
 * or any descendant's (a row counts once).
 */
export function tagUsage(
  rows: Tagged[],
  tree: CategoryTreeNode[],
): { own: Record<number, number>; family: Record<number, number> } {
  const byTag = new Map<number, Set<number>>();
  for (const row of rows) {
    for (const tag of row.category_ids) {
      let set = byTag.get(tag);
      if (!set) {
        set = new Set();
        byTag.set(tag, set);
      }
      set.add(row.id);
    }
  }
  const own: Record<number, number> = {};
  const family: Record<number, number> = {};
  function walk(node: CategoryTreeNode): Set<number> {
    const set = new Set(byTag.get(node.category.id) ?? []);
    for (const child of node.children) {
      for (const id of walk(child)) set.add(id);
    }
    own[node.category.id] = byTag.get(node.category.id)?.size ?? 0;
    family[node.category.id] = set.size;
    return set;
  }
  for (const node of tree) walk(node);
  return { own, family };
}

/** After a category delete: rows that had any of `ids` lose them and get `stamp`, as in the DB. */
export function withoutTags<T extends Tagged & { updated_at: string }>(
  rows: T[],
  ids: number[],
  stamp: string,
): T[] {
  const gone = new Set(ids);
  return rows.map((row) =>
    row.category_ids.some((c) => gone.has(c))
      ? { ...row, category_ids: row.category_ids.filter((c) => !gone.has(c)), updated_at: stamp }
      : row,
  );
}

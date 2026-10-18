import { computed } from "vue";
import {
  createCategory,
  listLiveCategories,
  moveCategory,
  softDeleteCategoryTree,
  updateCategory,
} from "../lib/db/categories";
import {
  buildCategoryTree,
  descendantIds,
  flattenTree,
  type CategoryTreeNode,
} from "../lib/categories/nest";
import type { Category } from "../lib/models/types";
import { useActivities } from "./useActivities";
import { useTemplates } from "./useTemplates";
import { useGroupTemplates } from "./useGroupTemplates";
import { useGroupMembers } from "./useGroupMembers";
import { listStore } from "./listStore";

export type { CategoryTreeNode };

const {
  rows: categories,
  loading,
  error,
  refresh,
  load,
} = listStore(listLiveCategories, "categories");

export function useCategories() {
  const { dropTags: dropActivityTags } = useActivities();
  const { dropTags: dropTemplateTags } = useTemplates();
  const { stampGroups } = useGroupTemplates();
  const { dropTags: dropMemberTags } = useGroupMembers();

  const tree = computed((): CategoryTreeNode[] =>
    buildCategoryTree(categories.value),
  );

  const flat = computed(() => flattenTree(tree.value));

  async function create(
    input: { name?: string; colour?: string | null; parent_id?: number | null } = {},
  ): Promise<Category> {
    const row = await createCategory({
      name: input.name ?? "untitled",
      colour: input.colour,
      parent_id: input.parent_id ?? null,
    });
    await refresh();
    return row;
  }

  async function update(
    id: number,
    patch: { name?: string; colour?: string | null },
  ): Promise<Category> {
    const row = await updateCategory(id, patch);
    categories.value = categories.value.map((c) => (c.id === id ? row : c));
    return row;
  }

  async function remove(id: number): Promise<void> {
    const gone = [id, ...descendantIds(categories.value, id)];
    const done = await softDeleteCategoryTree(id);
    categories.value = categories.value.filter((c) => !gone.includes(c.id));
    if (done == null) return;
    dropActivityTags(gone, done.stamp);
    dropTemplateTags(gone, done.stamp);
    stampGroups(done.groupIds, done.stamp);
    dropMemberTags(gone, done.stamp, done.groupIds);
  }

  async function move(
    id: number,
    parentId: number | null,
    beforeId: number | null,
  ): Promise<void> {
    await moveCategory(id, parentId, beforeId);
    await refresh();
  }

  return {
    categories,
    loading,
    error,
    refresh,
    load,
    tree,
    flat,
    create,
    update,
    remove,
    move,
  };
}

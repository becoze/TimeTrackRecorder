import { computed, ref } from "vue";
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

export type { CategoryTreeNode };

let loadPromise: Promise<void> | null = null;

const categories = ref<Category[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

export function useCategories() {
  const { refresh: refreshActivities } = useActivities();
  const { refresh: refreshTemplates } = useTemplates();

  async function refresh() {
    loading.value = true;
    error.value = null;
    try {
      categories.value = await listLiveCategories();
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
      console.error("Failed to load categories", e);
    } finally {
      loading.value = false;
    }
  }

  function load() {
    if (!loadPromise) {
      loadPromise = refresh().finally(() => {
        loadPromise = null;
      });
    }
    return loadPromise;
  }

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
    const gone = new Set([id, ...descendantIds(categories.value, id)]);
    await softDeleteCategoryTree(id);
    categories.value = categories.value.filter((c) => !gone.has(c.id));
    await refreshActivities();
    await refreshTemplates();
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

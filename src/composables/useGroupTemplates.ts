import { ref } from "vue";
import {
  createGroup,
  listLiveGroups,
  softDeleteGroup,
  updateGroupName,
} from "../lib/db/groups";
import type { GroupTemplate } from "../lib/models/types";

let loadPromise: Promise<void> | null = null;

const groups = ref<GroupTemplate[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

export function useGroupTemplates() {
  async function refresh() {
    loading.value = true;
    error.value = null;
    try {
      groups.value = await listLiveGroups();
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
      console.error("Failed to load groups", e);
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

  async function create(): Promise<GroupTemplate> {
    const row = await createGroup();
    await refresh();
    return groups.value.find((g) => g.id === row.id) ?? row;
  }

  async function rename(id: number, name: string): Promise<GroupTemplate> {
    const row = await updateGroupName(id, name);
    groups.value = groups.value.map((g) => (g.id === id ? row : g));
    return row;
  }

  async function remove(id: number): Promise<void> {
    await softDeleteGroup(id);
    groups.value = groups.value.filter((g) => g.id !== id);
  }

  return {
    groups,
    loading,
    error,
    refresh,
    load,
    create,
    rename,
    remove,
  };
}

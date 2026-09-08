import { ref } from "vue";
import {
  createTemplate,
  listLiveTemplates,
  softDeleteTemplate,
  updateTemplate,
} from "../lib/db/templates";
import type { Template } from "../lib/models/types";

let loadPromise: Promise<void> | null = null;

const templates = ref<Template[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

export function useTemplates() {
  async function refresh() {
    loading.value = true;
    error.value = null;
    try {
      templates.value = await listLiveTemplates();
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
      console.error("Failed to load templates", e);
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

  async function create(): Promise<Template> {
    const row = await createTemplate();
    await refresh();
    return templates.value.find((t) => t.id === row.id) ?? row;
  }

  async function update(
    id: number,
    patch: {
      topic?: string;
      colour?: string;
      category_id?: number | null;
      category_ids?: number[];
      note?: string | null;
    },
  ): Promise<Template> {
    const row = await updateTemplate(id, patch);
    templates.value = templates.value.map((t) => (t.id === id ? row : t));
    return row;
  }

  async function remove(id: number): Promise<void> {
    await softDeleteTemplate(id);
    templates.value = templates.value.filter((t) => t.id !== id);
  }

  return {
    templates,
    loading,
    error,
    refresh,
    load,
    create,
    update,
    remove,
  };
}

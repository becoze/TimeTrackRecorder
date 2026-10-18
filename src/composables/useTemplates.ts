import {
  createTemplate,
  listLiveTemplates,
  softDeleteTemplate,
  updateTemplate,
} from "../lib/db/templates";
import type { Template } from "../lib/models/types";
import { listStore } from "./listStore";
import { withoutTags } from "../lib/categories/usage";

const {
  rows: templates,
  loading,
  error,
  refresh,
  load,
} = listStore(listLiveTemplates, "templates");

export function useTemplates() {
  async function create(): Promise<Template> {
    const row = await createTemplate();
    templates.value = [...templates.value, row]; // new rows sort last
    return row;
  }

  async function update(
    id: number,
    patch: {
      topic?: string;
      colour?: string;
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

  /** A category delete stripped `ids` in the DB (stamped `stamp`); mirror it without a reload. */
  function dropTags(ids: number[], stamp: string) {
    templates.value = withoutTags(templates.value, ids, stamp);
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
    dropTags,
  };
}

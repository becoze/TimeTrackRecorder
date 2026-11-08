import {
  createTemplate,
  createTemplateFrom,
  listLiveTemplates,
  reorderTemplates,
  softDeleteTemplate,
  updateTemplate,
} from "../lib/db/templates";
import type { Template } from "../lib/models/types";
import { listStore } from "./listStore";
import { withoutTags } from "../lib/categories/usage";
import { withOrder } from "../lib/layout/listOrder";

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

  /** A new template with these fields (e.g. a group member saved to the bank), appended. */
  async function createFrom(fields: Parameters<typeof createTemplateFrom>[0]): Promise<Template> {
    const row = await createTemplateFrom(fields);
    templates.value = [...templates.value, row]; // new rows sort last
    return row;
  }

  /** The Library's new order (V3.4 T55): one write, mirrored without a reload. */
  async function reorder(ids: number[]): Promise<void> {
    const stamp = await reorderTemplates(ids);
    templates.value = withOrder(templates.value, ids, stamp);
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
    createFrom,
    update,
    remove,
    reorder,
    dropTags,
  };
}

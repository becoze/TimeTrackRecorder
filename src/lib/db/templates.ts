import { getDb } from "./client";
import type { Template } from "../models/types";
import { nextColour } from "../timeline/colourCycle";

const SELECT_COLS = `id, uuid, category_id, colour, topic, note, sort_order, updated_at, deleted_at`;

type TemplateRow = Omit<Template, "category_ids">;

async function attachCategoryIds(rows: TemplateRow[]): Promise<Template[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const joins = await db.select<{ template_id: number; category_id: number }[]>(
    `SELECT template_id, category_id FROM template_categories
     ORDER BY template_id ASC, sort_order ASC, category_id ASC`,
  );
  const map = new Map<number, number[]>();
  for (const j of joins) {
    const list = map.get(j.template_id) ?? [];
    list.push(j.category_id);
    map.set(j.template_id, list);
  }
  return rows.map((r) => ({ ...r, category_ids: map.get(r.id) ?? [] }));
}

export async function listCategoryIdsForTemplate(
  templateId: number,
): Promise<number[]> {
  const db = getDb();
  const rows = await db.select<{ category_id: number }[]>(
    `SELECT category_id FROM template_categories
     WHERE template_id = $1
     ORDER BY sort_order ASC, category_id ASC`,
    [templateId],
  );
  return rows.map((r) => r.category_id);
}

/** Replace template tags (pick order). Syncs `category_id` to the first tag. */
export async function setTemplateCategories(
  templateId: number,
  categoryIds: number[],
  updatedAt?: string,
): Promise<void> {
  const db = getDb();
  const ids = [...new Set(categoryIds)];
  await db.execute(
    `DELETE FROM template_categories WHERE template_id = $1`,
    [templateId],
  );
  for (let i = 0; i < ids.length; i++) {
    await db.execute(
      `INSERT INTO template_categories (template_id, category_id, sort_order)
       VALUES ($1, $2, $3)`,
      [templateId, ids[i], i + 1],
    );
  }
  const stamp = updatedAt ?? new Date().toISOString();
  await db.execute(
    `UPDATE templates
     SET category_id = $1, updated_at = $2
     WHERE id = $3`,
    [ids[0] ?? null, stamp, templateId],
  );
}

export async function listAllTemplates(): Promise<Template[]> {
  const db = getDb();
  const rows = await db.select<TemplateRow[]>(
    `SELECT ${SELECT_COLS}
     FROM templates
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
  return attachCategoryIds(rows);
}

export async function listLiveTemplates(): Promise<Template[]> {
  const db = getDb();
  const rows = await db.select<TemplateRow[]>(
    `SELECT ${SELECT_COLS}
     FROM templates
     WHERE deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
  return attachCategoryIds(rows);
}

export async function getTemplateByUuid(
  uuid: string,
): Promise<Template | null> {
  const db = getDb();
  const rows = await db.select<TemplateRow[]>(
    `SELECT ${SELECT_COLS} FROM templates WHERE uuid = $1`,
    [uuid],
  );
  const hydrated = await attachCategoryIds(rows);
  return hydrated[0] ?? null;
}

export async function getTemplateById(id: number): Promise<Template | null> {
  const db = getDb();
  const rows = await db.select<TemplateRow[]>(
    `SELECT ${SELECT_COLS} FROM templates WHERE id = $1`,
    [id],
  );
  const hydrated = await attachCategoryIds(rows);
  return hydrated[0] ?? null;
}

async function nextSortOrder(): Promise<number> {
  const db = getDb();
  const rows = await db.select<{ m: number | null }[]>(
    `SELECT MAX(sort_order) AS m FROM templates WHERE deleted_at IS NULL`,
  );
  return (rows[0]?.m ?? 0) + 1;
}

async function lastLiveColour(): Promise<string | null> {
  const db = getDb();
  const rows = await db.select<{ colour: string | null }[]>(
    `SELECT colour FROM templates
     WHERE deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) DESC, id DESC
     LIMIT 1`,
  );
  return rows[0]?.colour ?? null;
}

export interface UpsertTemplateInput {
  uuid: string;
  colour: string;
  topic: string;
  note: string | null;
  category_id: number | null;
  category_ids?: number[];
  updated_at: string;
  deleted_at: string | null;
  sort_order?: number | null;
}

export async function insertTemplate(
  input: UpsertTemplateInput,
): Promise<void> {
  const db = getDb();
  const sort = input.sort_order ?? (await nextSortOrder());
  const ids = input.category_ids ?? (input.category_id != null ? [input.category_id] : []);
  await db.execute(
    `INSERT INTO templates
      (uuid, category_id, colour, topic, note, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.uuid,
      ids[0] ?? null,
      input.colour,
      input.topic,
      input.note,
      sort,
      input.updated_at,
      input.deleted_at,
    ],
  );
  const row = await getTemplateByUuid(input.uuid);
  if (!row) throw new Error("insertTemplate: row missing after insert");
  await setTemplateCategories(row.id, ids, input.updated_at);
}

export async function replaceTemplateByUuid(
  input: UpsertTemplateInput,
): Promise<void> {
  const current = await getTemplateByUuid(input.uuid);
  const sort =
    input.sort_order ?? current?.sort_order ?? (await nextSortOrder());
  const ids =
    input.category_ids ??
    (input.category_id != null ? [input.category_id] : []);
  const db = getDb();
  await db.execute(
    `UPDATE templates
     SET category_id = $1, colour = $2, topic = $3, note = $4,
         sort_order = $5, updated_at = $6, deleted_at = $7
     WHERE uuid = $8`,
    [
      ids[0] ?? null,
      input.colour,
      input.topic,
      input.note,
      sort,
      input.updated_at,
      input.deleted_at,
      input.uuid,
    ],
  );
  const row = await getTemplateByUuid(input.uuid);
  if (!row) throw new Error("replaceTemplateByUuid: row missing");
  await setTemplateCategories(row.id, ids, input.updated_at);
}

export async function createTemplate(): Promise<Template> {
  const now = new Date().toISOString();
  const uuid = crypto.randomUUID();
  const colour = nextColour(await lastLiveColour());
  await insertTemplate({
    uuid,
    colour,
    topic: "untitled",
    note: null,
    category_id: null,
    category_ids: [],
    updated_at: now,
    deleted_at: null,
  });
  const row = await getTemplateByUuid(uuid);
  if (!row) throw new Error("createTemplate: row missing after insert");
  return row;
}

export async function updateTemplate(
  id: number,
  patch: {
    topic?: string;
    colour?: string;
    category_id?: number | null;
    category_ids?: number[];
    note?: string | null;
  },
): Promise<Template> {
  const current = await getTemplateById(id);
  if (!current || current.deleted_at) {
    throw new Error(`template ${id} not found`);
  }
  const topic =
    patch.topic !== undefined
      ? patch.topic.trim() || "untitled"
      : current.topic;
  const colour = patch.colour !== undefined ? patch.colour : current.colour;
  const note = patch.note !== undefined ? patch.note : current.note;
  const now = new Date().toISOString();
  const db = getDb();
  await db.execute(
    `UPDATE templates
     SET topic = $1, colour = $2, note = $3, updated_at = $4
     WHERE id = $5 AND deleted_at IS NULL`,
    [topic, colour, note, now, id],
  );
  if (patch.category_ids !== undefined) {
    await setTemplateCategories(id, patch.category_ids);
  } else if (patch.category_id !== undefined) {
    await setTemplateCategories(
      id,
      patch.category_id == null ? [] : [patch.category_id],
    );
  }
  const row = await getTemplateById(id);
  if (!row) throw new Error(`template ${id} missing after update`);
  return row;
}

export async function softDeleteTemplate(id: number): Promise<void> {
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute(
    `UPDATE templates SET deleted_at = $1, updated_at = $1
     WHERE id = $2 AND deleted_at IS NULL`,
    [now, id],
  );
}

export async function wipeTemplates(): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM template_categories`);
  await db.execute(`DELETE FROM templates`);
}

import { getDb } from "./client";
import type { Template } from "../models/types";
import { nextColour } from "../timeline/colourCycle";

const SELECT_COLS = `id, uuid, category_id, colour, topic, note, sort_order, updated_at, deleted_at`;

export async function listAllTemplates(): Promise<Template[]> {
  const db = getDb();
  return db.select<Template[]>(
    `SELECT ${SELECT_COLS}
     FROM templates
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
}

export async function listLiveTemplates(): Promise<Template[]> {
  const db = getDb();
  return db.select<Template[]>(
    `SELECT ${SELECT_COLS}
     FROM templates
     WHERE deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
}

export async function getTemplateByUuid(
  uuid: string,
): Promise<Template | null> {
  const db = getDb();
  const rows = await db.select<Template[]>(
    `SELECT ${SELECT_COLS} FROM templates WHERE uuid = $1`,
    [uuid],
  );
  return rows[0] ?? null;
}

export async function getTemplateById(id: number): Promise<Template | null> {
  const db = getDb();
  const rows = await db.select<Template[]>(
    `SELECT ${SELECT_COLS} FROM templates WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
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
  updated_at: string;
  deleted_at: string | null;
  sort_order?: number | null;
}

export async function insertTemplate(
  input: UpsertTemplateInput,
): Promise<void> {
  const db = getDb();
  const sort = input.sort_order ?? (await nextSortOrder());
  await db.execute(
    `INSERT INTO templates
      (uuid, category_id, colour, topic, note, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.uuid,
      input.category_id,
      input.colour,
      input.topic,
      input.note,
      sort,
      input.updated_at,
      input.deleted_at,
    ],
  );
}

export async function replaceTemplateByUuid(
  input: UpsertTemplateInput,
): Promise<void> {
  const db = getDb();
  const current = await getTemplateByUuid(input.uuid);
  const sort =
    input.sort_order ?? current?.sort_order ?? (await nextSortOrder());
  await db.execute(
    `UPDATE templates
     SET category_id = $1, colour = $2, topic = $3, note = $4,
         sort_order = $5, updated_at = $6, deleted_at = $7
     WHERE uuid = $8`,
    [
      input.category_id,
      input.colour,
      input.topic,
      input.note,
      sort,
      input.updated_at,
      input.deleted_at,
      input.uuid,
    ],
  );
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
  const categoryId =
    patch.category_id !== undefined ? patch.category_id : current.category_id;
  const note = patch.note !== undefined ? patch.note : current.note;
  const now = new Date().toISOString();
  const db = getDb();
  await db.execute(
    `UPDATE templates
     SET topic = $1, colour = $2, category_id = $3, note = $4, updated_at = $5
     WHERE id = $6 AND deleted_at IS NULL`,
    [topic, colour, categoryId, note, now, id],
  );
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
  await db.execute(`DELETE FROM templates`);
}

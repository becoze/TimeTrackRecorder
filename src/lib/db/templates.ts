import { getDb } from "./client";
import { idOf, runBatch, type RowRef, type Statement } from "./batch";
import type { Template } from "../models/types";
import { nextColour } from "../timeline/colourCycle";

const SELECT_COLS = `id, uuid, colour, topic, note, sort_order, updated_at, deleted_at`;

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

/** Statements that replace a template's tags (pick order) and stamp it. */
function templateTagStatements(
  template: RowRef,
  categories: RowRef[],
  stamp: string,
): Statement[] {
  const t = idOf("templates", template, "$1");
  return [
    {
      sql: `DELETE FROM template_categories WHERE template_id = ${t}`,
      args: [template],
    },
    ...[...new Set(categories)].map((category, i) => ({
      sql: `INSERT INTO template_categories (template_id, category_id, sort_order)
            VALUES (${t}, ${idOf("categories", category, "$2")}, $3)`,
      args: [template, category, i + 1],
    })),
    {
      sql: `UPDATE templates SET updated_at = $2 WHERE id = ${t}`,
      args: [template, stamp],
    },
  ];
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
  /** Tags in pick order (ids, or uuids of categories in the same batch). */
  category_ids: RowRef[];
  updated_at: string;
  deleted_at: string | null;
}

/**
 * Insert a template row (or replace it when `exists`, keeping its list position),
 * then its tags; keyed by uuid. `sortOrder` is used on insert only.
 */
export function templateWriteStatements(
  input: UpsertTemplateInput,
  exists: boolean,
  sortOrder: number,
): Statement[] {
  const row: Statement = exists
    ? {
        sql: `UPDATE templates
     SET colour = $1, topic = $2, note = $3, updated_at = $4, deleted_at = $5
     WHERE uuid = $6`,
        args: [
          input.colour,
          input.topic,
          input.note,
          input.updated_at,
          input.deleted_at,
          input.uuid,
        ],
      }
    : {
        sql: `INSERT INTO templates
      (uuid, colour, topic, note, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        args: [
          input.uuid,
          input.colour,
          input.topic,
          input.note,
          sortOrder,
          input.updated_at,
          input.deleted_at,
        ],
      };
  return [
    row,
    ...templateTagStatements(input.uuid, input.category_ids, input.updated_at),
  ];
}

/** Append a new template with its tags, in one transaction. */
export async function insertTemplate(input: UpsertTemplateInput): Promise<void> {
  await runBatch(templateWriteStatements(input, false, await nextSortOrder()));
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
  await runBatch([
    {
      sql: `UPDATE templates
     SET topic = $1, colour = $2, note = $3, updated_at = $4
     WHERE id = $5 AND deleted_at IS NULL`,
      args: [topic, colour, note, now, id],
    },
    ...(patch.category_ids === undefined
      ? []
      : templateTagStatements(id, patch.category_ids, now)),
  ]);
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

/** Replace import: delete all templates and their tags. */
export const WIPE_TEMPLATES: Statement[] = [
  { sql: `DELETE FROM template_categories`, args: [] },
  { sql: `DELETE FROM templates`, args: [] },
];

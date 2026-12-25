import { getDb } from "./client";
import {
  insertReturning,
  patchStatement,
  runBatch,
  sortOrderStatement,
  updateReturning,
  type RowRef,
  type Statement,
} from "./batch";
import {
  TEMPLATE_TAGS,
  tagStatements,
  tagsColumn,
  withTags,
  type TaggedRow,
} from "./tags";
import type { Template } from "../models/types";
import { nextColour } from "../timeline/colourCycle";

const SELECT_COLS = `id, uuid, colour, topic, note, duration_min, sort_order, updated_at, deleted_at,
  ${tagsColumn(TEMPLATE_TAGS)}`;

type TemplateRow = TaggedRow<Template>;

export async function listAllTemplates(): Promise<Template[]> {
  const db = getDb();
  const rows = await db.select<TemplateRow[]>(
    `SELECT ${SELECT_COLS}
     FROM templates
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
  return withTags(rows);
}

export async function listLiveTemplates(): Promise<Template[]> {
  const db = getDb();
  const rows = await db.select<TemplateRow[]>(
    `SELECT ${SELECT_COLS}
     FROM templates
     WHERE deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
  return withTags(rows);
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
  duration_min?: number | null;
  uuid: string;
  colour: string;
  topic: string;
  note: string | null;
  /** Tags in pick order (ids, or uuids of categories in the same batch). */
  category_ids: RowRef[];
  updated_at: string;
  deleted_at: string | null;
}

/** Insert a new template row (no tags) at list position `sortOrder`; keyed by uuid. */
function templateInsertStatement(input: UpsertTemplateInput, sortOrder: number): Statement {
  return {
    sql: `INSERT INTO templates
      (uuid, colour, topic, note, sort_order, updated_at, deleted_at, duration_min)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    args: [
      input.uuid,
      input.colour,
      input.topic,
      input.note,
      sortOrder,
      input.updated_at,
      input.deleted_at,
      input.duration_min ?? null,
    ],
  };
}

/** Insert a template row at list position `sortOrder`, then its tags; keyed by uuid. */
export function insertTemplateStatements(input: UpsertTemplateInput, sortOrder: number): Statement[] {
  return [
    templateInsertStatement(input, sortOrder),
    ...tagStatements(TEMPLATE_TAGS, input.uuid, input.category_ids, input.updated_at),
  ];
}

/** Replace the template with this uuid (it keeps its list position), then its tags. */
export function replaceTemplateStatements(input: UpsertTemplateInput): Statement[] {
  return [
    {
      sql: `UPDATE templates
     SET colour = $1, topic = $2, note = $3, updated_at = $4, deleted_at = $5, duration_min = $7
     WHERE uuid = $6`,
      args: [
        input.colour,
        input.topic,
        input.note,
        input.updated_at,
        input.deleted_at,
        input.uuid,
        input.duration_min ?? null,
      ],
    },
    ...tagStatements(TEMPLATE_TAGS, input.uuid, input.category_ids, input.updated_at),
  ];
}

/** Append a new template with these fields and tags (one transaction); returns its row. */
export async function createTemplateFrom(fields: {
  duration_min?: number | null;
  colour: string;
  topic: string;
  note: string | null;
  category_ids: number[];
}): Promise<Template> {
  const uuid = crypto.randomUUID();
  await runBatch(
    insertTemplateStatements(
      { ...fields, uuid, updated_at: new Date().toISOString(), deleted_at: null },
      await nextSortOrder(),
    ),
  );
  const rows = await getDb().select<TemplateRow[]>(
    `SELECT ${SELECT_COLS} FROM templates WHERE uuid = $1`,
    [uuid],
  );
  return withTags(rows)[0];
}

export async function createTemplate(): Promise<Template> {
  const colour = nextColour(await lastLiveColour());
  const row = await insertReturning<TemplateRow>(
    templateInsertStatement(
      {
        uuid: crypto.randomUUID(),
        colour,
        topic: "untitled",
        note: null,
        category_ids: [],
        updated_at: new Date().toISOString(),
        deleted_at: null,
      },
      await nextSortOrder(),
    ),
    SELECT_COLS,
  );
  return withTags([row])[0];
}

const PATCHABLE = ["topic", "colour", "note", "duration_min"] as const;

export async function updateTemplate(
  id: number,
  patch: {
    topic?: string;
    colour?: string;
    category_ids?: number[];
    duration_min?: number | null;
    note?: string | null;
  },
): Promise<Template> {
  const now = new Date().toISOString();
  const topic =
    patch.topic === undefined ? undefined : patch.topic.trim() || "untitled";
  const row = await updateReturning<TemplateRow>(
    "template",
    "templates",
    SELECT_COLS,
    id,
    patchStatement("templates", PATCHABLE, id, { ...patch, topic }, now),
    patch.category_ids === undefined
      ? []
      : tagStatements(TEMPLATE_TAGS, id, patch.category_ids, now),
  );
  return withTags([row])[0];
}

/** The Library's new template order (V3.4 T55), one write; returns the stamp. */
export async function reorderTemplates(ids: number[]): Promise<string> {
  const stamp = new Date().toISOString();
  await runBatch([sortOrderStatement("templates", ids, stamp)]);
  return stamp;
}

export async function softDeleteTemplate(id: number): Promise<void> {
  await runBatch([
    {
      sql: `UPDATE templates SET deleted_at = $1, updated_at = $1
     WHERE id = $2 AND deleted_at IS NULL`,
      args: [new Date().toISOString(), id],
    },
  ]);
}

/** Replace import: delete all templates and their tags. */
export const WIPE_TEMPLATES: Statement[] = [
  { sql: `DELETE FROM template_categories`, args: [] },
  { sql: `DELETE FROM templates`, args: [] },
];

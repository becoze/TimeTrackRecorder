import { getDb } from "./client";
import {
  insertReturning,
  patchStatement,
  runBatch,
  updateReturning,
  type RowRef,
  type Statement,
} from "./batch";
import {
  ACTIVITY_TAGS,
  tagStatements,
  tagsColumn,
  withTags,
  type TaggedRow,
} from "./tags";
import type { ActivityObject } from "../models/types";
import { nextColour } from "../timeline/colourCycle";

export interface CreateActivityInput {
  start_at: string;
  end_at: string;
  colour?: string;
  topic?: string;
  note?: string | null;
}

/** Activity columns plus its tags; the query must name the table `activity_objects`. */
export const ACTIVITY_COLS = `id, uuid, topic, colour, start_at, end_at,
            note, parent_id, created_at, updated_at, deleted_at,
            ${tagsColumn(ACTIVITY_TAGS)}`;

export type ActivityRow = TaggedRow<ActivityObject>;

/** Live activities joined to each tag. One activity may appear on several tags. */
export async function listCategoryActivityJoins(): Promise<
  { category_id: number; activity_id: number }[]
> {
  const db = getDb();
  return db.select<{ category_id: number; activity_id: number }[]>(
    `SELECT j.category_id AS category_id, a.id AS activity_id
     FROM activity_object_categories j
     INNER JOIN activity_objects a ON a.id = j.activity_id
     WHERE a.deleted_at IS NULL`,
  );
}

/** Live AOs that have this tag (join). */
export async function listActivitiesByCategory(
  categoryId: number,
): Promise<ActivityObject[]> {
  const db = getDb();
  const rows = await db.select<ActivityRow[]>(
    `SELECT ${ACTIVITY_COLS}
     FROM activity_objects
     INNER JOIN activity_object_categories j ON j.activity_id = activity_objects.id
     WHERE activity_objects.deleted_at IS NULL AND j.category_id = $1
     ORDER BY activity_objects.start_at ASC, activity_objects.id ASC`,
    [categoryId],
  );
  return withTags(rows);
}

/** All non-deleted AOs, oldest first. */
export async function listActivities(): Promise<ActivityObject[]> {
  const db = getDb();
  const rows = await db.select<ActivityRow[]>(
    `SELECT ${ACTIVITY_COLS}
     FROM activity_objects
     WHERE deleted_at IS NULL
     ORDER BY start_at ASC, id ASC`,
  );
  return withTags(rows);
}

/** Colour of the most recently inserted non-deleted AO (for cycle). */
export async function getLastColour(): Promise<string | null> {
  const db = getDb();
  const rows = await db.select<{ colour: string | null }[]>(
    `SELECT colour FROM activity_objects
     WHERE deleted_at IS NULL AND colour IS NOT NULL
     ORDER BY id DESC
     LIMIT 1`,
  );
  return rows[0]?.colour ?? null;
}

/** Insert a new AO; returns the full row. */
export async function createActivity(
  input: CreateActivityInput,
): Promise<ActivityObject> {
  const now = new Date().toISOString();
  const row = await insertReturning<ActivityRow>(
    activityInsertStatement({
      uuid: crypto.randomUUID(),
      topic: input.topic ?? "untitled",
      colour: input.colour ?? nextColour(await getLastColour()),
      start_at: input.start_at,
      end_at: input.end_at,
      note: input.note ?? null,
      category_ids: [],
      updated_at: now,
      deleted_at: null,
    }),
    ACTIVITY_COLS,
  );
  return withTags([row])[0];
}

export interface UpdateActivityInput {
  topic?: string;
  colour?: string | null;
  category_ids?: number[];
  start_at?: string;
  end_at?: string;
  note?: string | null;
}

const PATCHABLE = ["topic", "colour", "start_at", "end_at", "note"] as const;

/** Patch only the given fields; bumps updated_at. Row and tags change in one transaction. */
export async function updateActivity(
  id: number,
  patch: UpdateActivityInput,
): Promise<ActivityObject> {
  const now = new Date().toISOString();
  const row = await updateReturning<ActivityRow>(
    "activity",
    "activity_objects",
    ACTIVITY_COLS,
    id,
    patchStatement("activity_objects", PATCHABLE, id, { ...patch }, now),
    patch.category_ids === undefined
      ? []
      : tagStatements(ACTIVITY_TAGS, id, patch.category_ids, now),
  );
  return withTags([row])[0];
}

/** Soft-delete (tombstone) for sync-ready discard / confirmed delete of saved AOs. */
export async function softDeleteActivity(id: number): Promise<void> {
  await runBatch([tombstoneActivity(id, new Date().toISOString())]);
}

/** Tombstones one AO (stamped `now`). */
export function tombstoneActivity(id: number, now: string): Statement {
  return {
    sql: `UPDATE activity_objects SET deleted_at = $1, updated_at = $1 WHERE id = $2`,
    args: [now, id],
  };
}

/** Hard-delete: drop the row (mis-draw / never intentionally saved). */
export async function hardDeleteActivity(id: number): Promise<void> {
  await runBatch([
    { sql: `DELETE FROM activity_object_categories WHERE activity_id = $1`, args: [id] },
    { sql: `DELETE FROM activity_objects WHERE id = $1`, args: [id] },
  ]);
}

/** All AO rows including tombstones (for export / merge). */
export async function listAllActivities(): Promise<ActivityObject[]> {
  const db = getDb();
  const rows = await db.select<ActivityRow[]>(
    `SELECT ${ACTIVITY_COLS}
     FROM activity_objects
     ORDER BY start_at ASC, id ASC`,
  );
  return withTags(rows);
}

export interface UpsertActivityInput {
  uuid: string;
  topic: string;
  colour: string | null;
  start_at: string;
  end_at: string;
  note: string | null;
  /** Tags in pick order (ids, or uuids of categories in the same batch); written with the row's updated_at. */
  category_ids: RowRef[];
  updated_at: string;
  deleted_at: string | null;
  /** Used only on insert; defaults to updated_at. */
  created_at?: string;
}

/** Insert a new AO row (no tags); keyed by uuid. */
function activityInsertStatement(input: UpsertActivityInput): Statement {
  return {
    sql: `INSERT INTO activity_objects
      (uuid, topic, colour, start_at, end_at, note,
       parent_id, created_at, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9)`,
    args: [
      input.uuid,
      input.topic,
      input.colour,
      input.start_at,
      input.end_at,
      input.note,
      input.created_at ?? input.updated_at,
      input.updated_at,
      input.deleted_at,
    ],
  };
}

/** Insert the row (or replace it when `exists`), then its tags; keyed by uuid. */
export function activityWriteStatements(
  input: UpsertActivityInput,
  exists: boolean,
): Statement[] {
  const row: Statement = exists
    ? {
        sql: `UPDATE activity_objects
     SET topic = $1, colour = $2, start_at = $3, end_at = $4,
         note = $5, updated_at = $6, deleted_at = $7, parent_id = NULL
     WHERE uuid = $8`,
        args: [
          input.topic,
          input.colour,
          input.start_at,
          input.end_at,
          input.note,
          input.updated_at,
          input.deleted_at,
          input.uuid,
        ],
      }
    : activityInsertStatement(input);
  return [
    row,
    ...tagStatements(ACTIVITY_TAGS, input.uuid, input.category_ids, input.updated_at),
  ];
}

/** Replace import: delete all AOs and their tags. Keeps app_settings. */
export const WIPE_ACTIVITIES: Statement[] = [
  { sql: `DELETE FROM activity_object_categories`, args: [] },
  { sql: `DELETE FROM activity_objects`, args: [] },
];

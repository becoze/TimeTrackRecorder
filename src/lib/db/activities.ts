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
  /** The columns it was drawn in (V3.4 T62); omitted = not placed. */
  start_col?: number | null;
  end_col?: number | null;
  /** The slots it was drawn in (V3.4 T69); omitted = the centre. */
  start_slot?: number;
  end_slot?: number;
}

/** Activity columns plus its tags; the query must name the table `activity_objects`. */
export const ACTIVITY_COLS = `id, uuid, topic, colour, start_at, end_at,
            note, parent_id, start_col, end_col, turn_min, start_slot, end_slot, created_at, updated_at, deleted_at,
            ${tagsColumn(ACTIVITY_TAGS)}`;

export type ActivityRow = TaggedRow<ActivityObject>;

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
async function getLastColour(): Promise<string | null> {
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
      start_col: input.start_col ?? null,
      end_col: input.end_col ?? null,
      turn_min: null,
      start_slot: input.start_slot ?? 0,
      end_slot: input.end_slot ?? 0,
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
  start_col?: number | null;
  end_col?: number | null;
  turn_min?: number | null;
  start_slot?: number;
  end_slot?: number;
}

const PATCHABLE = ["topic", "colour", "start_at", "end_at", "note", "start_col", "end_col", "turn_min", "start_slot", "end_slot"] as const;

/** Patch only the given fields; bumps updated_at. Row and tags change in one transaction. */
export async function updateActivity(
  id: number,
  patch: UpdateActivityInput,
  /** More writes in the same batch, at the same stamp (V3.4 T75: Lines moved into a freed centre). */
  more: (stamp: string) => Statement[] = () => [],
): Promise<ActivityObject> {
  const now = new Date().toISOString();
  const row = await updateReturning<ActivityRow>(
    "activity",
    "activity_objects",
    ACTIVITY_COLS,
    id,
    patchStatement("activity_objects", PATCHABLE, id, { ...patch }, now),
    [
      ...(patch.category_ids === undefined ? [] : tagStatements(ACTIVITY_TAGS, id, patch.category_ids, now)),
      ...more(now),
    ],
  );
  return withTags([row])[0];
}

/**
 * Sets the given fields of a live activity (tags too, when given) and stamps it: an undo or redo
 * writing a step's values back (V3.4 T63).
 */
export function activityPatchStatements(id: number, patch: UpdateActivityInput, stamp: string): Statement[] {
  const keys = PATCHABLE.filter((k) => patch[k] !== undefined);
  return [
    ...(keys.length > 0 ? [patchStatement("activity_objects", PATCHABLE, id, { ...patch }, stamp)] : []),
    ...(patch.category_ids === undefined ? [] : tagStatements(ACTIVITY_TAGS, id, patch.category_ids, stamp)),
  ];
}

/** Brings a tombstoned activity back (an undone delete, a redone draw; V3.4 T63 Q3, Q4). */
export function restoreActivityStatement(id: number, stamp: string): Statement {
  return {
    sql: `UPDATE activity_objects SET deleted_at = NULL, updated_at = $1 WHERE id = $2 AND deleted_at IS NOT NULL`,
    args: [stamp, id],
  };
}

/** Soft-delete (tombstone) for sync-ready discard / confirmed delete of saved AOs. */
export async function softDeleteActivity(id: number, more: (stamp: string) => Statement[] = () => []): Promise<string> {
  const now = new Date().toISOString();
  await runBatch([tombstoneActivity(id, now), ...more(now)]);
  return now;
}

/** Tombstones one AO (stamped `now`). */
export function tombstoneActivity(id: number, now: string): Statement {
  return {
    sql: `UPDATE activity_objects SET deleted_at = $1, updated_at = $1 WHERE id = $2`,
    args: [now, id],
  };
}

/**
 * True when a live activity has no station columns yet (V3.4 T62: the upgrade, an old import) or a
 * station beside the centre (T75 Q12: maybe with no main lane there).
 */
export async function hasUnsettledActivities(): Promise<boolean> {
  const rows = await getDb().select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM activity_objects WHERE deleted_at IS NULL AND (start_col IS NULL OR start_slot <> 0 OR end_slot <> 0)`,
  );
  return (rows[0]?.n ?? 0) > 0;
}

/**
 * Places an unplaced activity straight in `column`. Not stamped: filling the new columns is part
 * of the upgrade, like a migration default, not an edit (V3.4 T62 B2). A row placed meanwhile stays.
 */
export function placeActivityStatement(id: number, column: number): Statement {
  return {
    sql: `UPDATE activity_objects SET start_col = $1, end_col = $1 WHERE id = $2 AND start_col IS NULL`,
    args: [column, id],
  };
}

/** Moves a Line's stations into the centre at boot or after an import (V3.4 T75 Q12); not stamped, as placing isn't. */
export function slotActivityStatement(id: number, startSlot: number, endSlot: number, turnMin: number | null): Statement {
  return {
    sql: `UPDATE activity_objects SET start_slot = $1, end_slot = $2, turn_min = $3 WHERE id = $4`,
    args: [startSlot, endSlot, turnMin, id],
  };
}

/** Hard-delete: drop the row (mis-draw / never intentionally saved). */
export async function hardDeleteActivity(id: number, more: (stamp: string) => Statement[] = () => []): Promise<string> {
  const now = new Date().toISOString();
  await runBatch([
    { sql: `DELETE FROM activity_object_categories WHERE activity_id = $1`, args: [id] },
    { sql: `DELETE FROM activity_objects WHERE id = $1`, args: [id] },
    ...more(now),
  ]);
  return now;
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
  /** Station columns and the bend (V3.4 T62); null = not placed / the middle. */
  start_col: number | null;
  end_col: number | null;
  turn_min: number | null;
  /** Station slots (V3.4 T69); 0 = the centre. */
  start_slot: number;
  end_slot: number;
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
       parent_id, start_col, end_col, turn_min, start_slot, end_slot, created_at, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9, $13, $14, $10, $11, $12)`,
    args: [
      input.uuid,
      input.topic,
      input.colour,
      input.start_at,
      input.end_at,
      input.note,
      input.start_col,
      input.end_col,
      input.turn_min,
      input.created_at ?? input.updated_at,
      input.updated_at,
      input.deleted_at,
      input.start_slot,
      input.end_slot,
    ],
  };
}

/** Insert the row, then its tags; keyed by uuid. */
export function insertActivityStatements(input: UpsertActivityInput): Statement[] {
  return [
    activityInsertStatement(input),
    ...tagStatements(ACTIVITY_TAGS, input.uuid, input.category_ids, input.updated_at),
  ];
}

/** Replace the row with this uuid, then its tags. */
export function replaceActivityStatements(input: UpsertActivityInput): Statement[] {
  return [
    {
      sql: `UPDATE activity_objects
     SET topic = $1, colour = $2, start_at = $3, end_at = $4,
         note = $5, updated_at = $6, deleted_at = $7, parent_id = NULL,
         start_col = $8, end_col = $9, turn_min = $10, start_slot = $12, end_slot = $13
     WHERE uuid = $11`,
      args: [
        input.topic,
        input.colour,
        input.start_at,
        input.end_at,
        input.note,
        input.updated_at,
        input.deleted_at,
        input.start_col,
        input.end_col,
        input.turn_min,
        input.uuid,
        input.start_slot,
        input.end_slot,
      ],
    },
    ...tagStatements(ACTIVITY_TAGS, input.uuid, input.category_ids, input.updated_at),
  ];
}

/** Replace import: delete all AOs and their tags. Keeps app_settings. */
export const WIPE_ACTIVITIES: Statement[] = [
  { sql: `DELETE FROM activity_object_categories`, args: [] },
  { sql: `DELETE FROM activity_objects`, args: [] },
];

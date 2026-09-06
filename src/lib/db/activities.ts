import { getDb } from "./client";
import type { ActivityObject } from "../models/types";
import { nextColour } from "../timeline/colourCycle";

export interface CreateActivityInput {
  start_at: string;
  end_at: string;
  colour?: string;
  topic?: string;
}

const SELECT_COLS = `id, uuid, topic, category_id, colour, start_at, end_at,
            note, parent_id, created_at, updated_at, deleted_at`;

/** Live AOs with this category (usage list). */
export async function listActivitiesByCategory(
  categoryId: number,
): Promise<ActivityObject[]> {
  const db = getDb();
  return db.select<ActivityObject[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects
     WHERE deleted_at IS NULL AND category_id = $1
     ORDER BY start_at ASC, id ASC`,
    [categoryId],
  );
}

/** All non-deleted AOs, oldest first. */
export async function listActivities(): Promise<ActivityObject[]> {
  const db = getDb();
  return db.select<ActivityObject[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects
     WHERE deleted_at IS NULL
     ORDER BY start_at ASC, id ASC`,
  );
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
  const db = getDb();
  const now = new Date().toISOString();
  const uuid = crypto.randomUUID();
  const topic = input.topic ?? "untitled";
  const colour = input.colour ?? nextColour(await getLastColour());
  const start = input.start_at;
  const end = input.end_at;

  const result = await db.execute(
    `INSERT INTO activity_objects
      (uuid, topic, category_id, colour, start_at, end_at, note,
       parent_id, created_at, updated_at, deleted_at)
     VALUES ($1, $2, NULL, $3, $4, $5, NULL, NULL, $6, $7, NULL)`,
    [uuid, topic, colour, start, end, now, now],
  );

  const id = result.lastInsertId;
  if (id == null) {
    throw new Error("createActivity: missing lastInsertId");
  }

  const rows = await db.select<ActivityObject[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) {
    throw new Error(`createActivity: row ${id} not found after insert`);
  }
  return row;
}

export interface UpdateActivityInput {
  topic?: string;
  colour?: string | null;
  category_id?: number | null;
  start_at?: string;
  end_at?: string;
  note?: string | null;
}

const SELECT_ONE = `SELECT ${SELECT_COLS}
     FROM activity_objects WHERE id = $1`;

async function fetchById(id: number): Promise<ActivityObject> {
  const db = getDb();
  const rows = await db.select<ActivityObject[]>(SELECT_ONE, [id]);
  const row = rows[0];
  if (!row) {
    throw new Error(`activity ${id} not found`);
  }
  return row;
}

/** Patch fields; bumps updated_at. */
export async function updateActivity(
  id: number,
  patch: UpdateActivityInput,
): Promise<ActivityObject> {
  const current = await fetchById(id);
  const start = patch.start_at ?? current.start_at;
  const end = patch.end_at ?? current.end_at;
  const topic = patch.topic ?? current.topic;
  const colour =
    patch.colour !== undefined ? patch.colour : current.colour;
  const categoryId =
    patch.category_id !== undefined ? patch.category_id : current.category_id;
  const note = patch.note !== undefined ? patch.note : current.note;
  const now = new Date().toISOString();

  const db = getDb();
  await db.execute(
    `UPDATE activity_objects
     SET topic = $1, colour = $2, start_at = $3, end_at = $4,
         note = $5, updated_at = $6, category_id = $7
     WHERE id = $8 AND deleted_at IS NULL`,
    [topic, colour, start, end, note, now, categoryId, id],
  );
  return fetchById(id);
}

/** Soft-delete (tombstone) for sync-ready discard / confirmed delete of saved AOs. */
export async function softDeleteActivity(id: number): Promise<void> {
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute(
    `UPDATE activity_objects SET deleted_at = $1, updated_at = $1 WHERE id = $2`,
    [now, id],
  );
}

/** Hard-delete: drop the row (mis-draw / never intentionally saved). */
export async function hardDeleteActivity(id: number): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM activity_objects WHERE id = $1`, [id]);
}

/** All AO rows including tombstones (for export / merge). */
export async function listAllActivities(): Promise<ActivityObject[]> {
  const db = getDb();
  return db.select<ActivityObject[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects
     ORDER BY start_at ASC, id ASC`,
  );
}

export async function getActivityByUuid(
  uuid: string,
): Promise<ActivityObject | null> {
  const db = getDb();
  const rows = await db.select<ActivityObject[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects WHERE uuid = $1`,
    [uuid],
  );
  return rows[0] ?? null;
}

export interface UpsertActivityInput {
  uuid: string;
  topic: string;
  colour: string | null;
  start_at: string;
  end_at: string;
  note: string | null;
  updated_at: string;
  deleted_at: string | null;
  /** Used only on insert; defaults to updated_at. */
  created_at?: string;
}

export async function insertActivityFromExport(
  input: UpsertActivityInput,
): Promise<void> {
  const db = getDb();
  const created = input.created_at ?? input.updated_at;
  await db.execute(
    `INSERT INTO activity_objects
      (uuid, topic, category_id, colour, start_at, end_at, note,
       parent_id, created_at, updated_at, deleted_at)
     VALUES ($1, $2, NULL, $3, $4, $5, $6, NULL, $7, $8, $9)`,
    [
      input.uuid,
      input.topic,
      input.colour,
      input.start_at,
      input.end_at,
      input.note,
      created,
      input.updated_at,
      input.deleted_at,
    ],
  );
}

export async function replaceActivityByUuid(
  input: UpsertActivityInput,
): Promise<void> {
  const db = getDb();
  await db.execute(
    `UPDATE activity_objects
     SET topic = $1, colour = $2, start_at = $3, end_at = $4,
         note = $5, updated_at = $6, deleted_at = $7, category_id = NULL, parent_id = NULL
     WHERE uuid = $8`,
    [
      input.topic,
      input.colour,
      input.start_at,
      input.end_at,
      input.note,
      input.updated_at,
      input.deleted_at,
      input.uuid,
    ],
  );
}

/** Hard-delete all AOs (replace import). Keeps app_settings. */
export async function wipeActivities(): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM activity_objects`);
}

import { getDb } from "./client";
import type { ActivityObject } from "../models/types";
import { nextColour } from "../timeline/colourCycle";

export interface CreateActivityInput {
  start_at: string;
  end_at: string;
  colour?: string;
  topic?: string;
  note?: string | null;
}

const SELECT_COLS = `id, uuid, topic, colour, start_at, end_at,
            note, parent_id, created_at, updated_at, deleted_at`;

type ActivityRow = Omit<ActivityObject, "category_ids">;

/** Attach each row's tags (pick order) with one query over the rows read. */
export async function attachCategoryIds(
  rows: ActivityRow[],
): Promise<ActivityObject[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const joins = await db.select<{ activity_id: number; category_id: number }[]>(
    `SELECT activity_id, category_id FROM activity_object_categories
     WHERE activity_id IN (SELECT value FROM json_each($1))
     ORDER BY activity_id ASC, sort_order ASC, category_id ASC`,
    [JSON.stringify(rows.map((r) => r.id))],
  );
  const map = new Map<number, number[]>();
  for (const j of joins) {
    const list = map.get(j.activity_id) ?? [];
    list.push(j.category_id);
    map.set(j.activity_id, list);
  }
  return rows.map((r) => ({ ...r, category_ids: map.get(r.id) ?? [] }));
}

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
    `SELECT a.id, a.uuid, a.topic, a.colour, a.start_at, a.end_at,
            a.note, a.parent_id, a.created_at, a.updated_at, a.deleted_at
     FROM activity_objects a
     INNER JOIN activity_object_categories j ON j.activity_id = a.id
     WHERE a.deleted_at IS NULL AND j.category_id = $1
     ORDER BY a.start_at ASC, a.id ASC`,
    [categoryId],
  );
  return attachCategoryIds(rows);
}

/** Replace AO tags (pick order); stamps updated_at (default now). */
export async function setActivityCategories(
  activityId: number,
  categoryIds: number[],
  updatedAt?: string,
): Promise<void> {
  const db = getDb();
  const ids = [...new Set(categoryIds)];
  await db.execute(
    `DELETE FROM activity_object_categories WHERE activity_id = $1`,
    [activityId],
  );
  for (let i = 0; i < ids.length; i++) {
    await db.execute(
      `INSERT INTO activity_object_categories (activity_id, category_id, sort_order)
       VALUES ($1, $2, $3)`,
      [activityId, ids[i], i + 1],
    );
  }
  const stamp = updatedAt ?? new Date().toISOString();
  await db.execute(
    `UPDATE activity_objects SET updated_at = $1 WHERE id = $2 AND deleted_at IS NULL`,
    [stamp, activityId],
  );
}

/** All non-deleted AOs, oldest first. */
export async function listActivities(): Promise<ActivityObject[]> {
  const db = getDb();
  const rows = await db.select<ActivityRow[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects
     WHERE deleted_at IS NULL
     ORDER BY start_at ASC, id ASC`,
  );
  return attachCategoryIds(rows);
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
  const note = input.note ?? null;

  const result = await db.execute(
    `INSERT INTO activity_objects
      (uuid, topic, colour, start_at, end_at, note,
       parent_id, created_at, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, NULL)`,
    [uuid, topic, colour, start, end, note, now, now],
  );

  const id = result.lastInsertId;
  if (id == null) {
    throw new Error("createActivity: missing lastInsertId");
  }

  const rows = await db.select<ActivityRow[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) {
    throw new Error(`createActivity: row ${id} not found after insert`);
  }
  return { ...row, category_ids: [] };
}

export interface UpdateActivityInput {
  topic?: string;
  colour?: string | null;
  category_ids?: number[];
  start_at?: string;
  end_at?: string;
  note?: string | null;
}

const SELECT_ONE = `SELECT ${SELECT_COLS}
     FROM activity_objects WHERE id = $1`;

async function fetchById(id: number): Promise<ActivityObject> {
  const db = getDb();
  const rows = await db.select<ActivityRow[]>(SELECT_ONE, [id]);
  if (rows.length === 0) {
    throw new Error(`activity ${id} not found`);
  }
  const [row] = await attachCategoryIds(rows);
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
  const note = patch.note !== undefined ? patch.note : current.note;
  const now = new Date().toISOString();

  const db = getDb();
  await db.execute(
    `UPDATE activity_objects
     SET topic = $1, colour = $2, start_at = $3, end_at = $4,
         note = $5, updated_at = $6
     WHERE id = $7 AND deleted_at IS NULL`,
    [topic, colour, start, end, note, now, id],
  );
  if (patch.category_ids !== undefined) {
    await setActivityCategories(id, patch.category_ids);
  }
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
  await db.execute(
    `DELETE FROM activity_object_categories WHERE activity_id = $1`,
    [id],
  );
  await db.execute(`DELETE FROM activity_objects WHERE id = $1`, [id]);
}

/** All AO rows including tombstones (for export / merge). */
export async function listAllActivities(): Promise<ActivityObject[]> {
  const db = getDb();
  const rows = await db.select<ActivityRow[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects
     ORDER BY start_at ASC, id ASC`,
  );
  return attachCategoryIds(rows);
}

export async function getActivityByUuid(
  uuid: string,
): Promise<ActivityObject | null> {
  const db = getDb();
  const rows = await db.select<ActivityRow[]>(
    `SELECT ${SELECT_COLS}
     FROM activity_objects WHERE uuid = $1`,
    [uuid],
  );
  if (rows.length === 0) return null;
  const [row] = await attachCategoryIds(rows);
  return row;
}

export interface UpsertActivityInput {
  uuid: string;
  topic: string;
  colour: string | null;
  start_at: string;
  end_at: string;
  note: string | null;
  /** Tags in pick order; written with the row's updated_at. */
  category_ids: number[];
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
  const result = await db.execute(
    `INSERT INTO activity_objects
      (uuid, topic, colour, start_at, end_at, note,
       parent_id, created_at, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9)`,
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
  const id = result.lastInsertId;
  if (id == null) {
    throw new Error("insertActivityFromExport: missing lastInsertId");
  }
  await setActivityCategories(id, input.category_ids, input.updated_at);
}

export async function replaceActivityByUuid(
  input: UpsertActivityInput,
): Promise<void> {
  const db = getDb();
  await db.execute(
    `UPDATE activity_objects
     SET topic = $1, colour = $2, start_at = $3, end_at = $4,
         note = $5, updated_at = $6, deleted_at = $7, parent_id = NULL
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
  const row = await getActivityByUuid(input.uuid);
  if (!row) throw new Error("replaceActivityByUuid: row missing");
  await setActivityCategories(row.id, input.category_ids, input.updated_at);
}

/** Hard-delete all AOs (replace import). Keeps app_settings. */
export async function wipeActivities(): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM activity_object_categories`);
  await db.execute(`DELETE FROM activity_objects`);
}

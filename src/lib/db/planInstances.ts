import { getDb } from "./client";
import { attachCategoryIds, softDeleteActivity } from "./activities";
import type { ActivityObject } from "../models/types";

export interface PlanInstance {
  id: number;
  uuid: string;
  name: string;
  /** Group t = 0, UTC ISO. */
  origin_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface PlanInstanceMember {
  activity_id: number;
  sort_order: number;
  activity: ActivityObject;
  category_ids: number[];
}

const INSTANCE_COLS = `id, uuid, name, origin_at, updated_at, deleted_at`;

async function fetchInstance(id: number): Promise<PlanInstance | null> {
  const db = getDb();
  const rows = await db.select<PlanInstance[]>(
    `SELECT ${INSTANCE_COLS} FROM plan_instances WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function listAllPlanInstances(): Promise<PlanInstance[]> {
  const db = getDb();
  return db.select<PlanInstance[]>(
    `SELECT ${INSTANCE_COLS} FROM plan_instances ORDER BY id ASC`,
  );
}

export async function getPlanInstanceByUuid(
  uuid: string,
): Promise<PlanInstance | null> {
  const db = getDb();
  const rows = await db.select<PlanInstance[]>(
    `SELECT ${INSTANCE_COLS} FROM plan_instances WHERE uuid = $1`,
    [uuid],
  );
  return rows[0] ?? null;
}

export async function memberActivityIds(
  instanceId: number,
): Promise<{ activity_id: number; sort_order: number; uuid: string }[]> {
  const db = getDb();
  return db.select(
    `SELECT m.activity_id, m.sort_order, a.uuid
     FROM plan_instance_members m
     INNER JOIN activity_objects a ON a.id = m.activity_id
     WHERE m.instance_id = $1
     ORDER BY m.sort_order ASC, m.activity_id ASC`,
    [instanceId],
  );
}

export async function listLivePlanLinks(): Promise<
  { activity_id: number; instance_id: number }[]
> {
  const db = getDb();
  return db.select(
    `SELECT m.activity_id, m.instance_id
     FROM plan_instance_members m
     INNER JOIN plan_instances i ON i.id = m.instance_id
     WHERE i.deleted_at IS NULL`,
  );
}

/** Live stick that contains this activity, or null. */
export async function getLiveInstanceForActivity(
  activityId: number,
): Promise<PlanInstance | null> {
  const db = getDb();
  const rows = await db.select<PlanInstance[]>(
    `SELECT i.id, i.uuid, i.name, i.origin_at, i.updated_at, i.deleted_at
     FROM plan_instances i
     INNER JOIN plan_instance_members m ON m.instance_id = i.id
     WHERE m.activity_id = $1 AND i.deleted_at IS NULL`,
    [activityId],
  );
  return rows[0] ?? null;
}

export async function listInstanceActivities(
  instanceId: number,
): Promise<ActivityObject[]> {
  const db = getDb();
  const rows = await db.select<Omit<ActivityObject, "category_ids">[]>(
    `SELECT a.id, a.uuid, a.topic, a.colour, a.start_at, a.end_at,
            a.note, a.parent_id, a.created_at, a.updated_at, a.deleted_at
     FROM activity_objects a
     INNER JOIN plan_instance_members m ON m.activity_id = a.id
     WHERE m.instance_id = $1 AND a.deleted_at IS NULL
     ORDER BY m.sort_order ASC, a.id ASC`,
    [instanceId],
  );
  return attachCategoryIds(rows);
}

export async function createPlanInstance(input: {
  name: string;
  origin_at: string;
  activityIds: number[];
}): Promise<PlanInstance> {
  const db = getDb();
  const now = new Date().toISOString();
  const uuid = crypto.randomUUID();
  const result = await db.execute(
    `INSERT INTO plan_instances (uuid, name, origin_at, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, NULL)`,
    [uuid, input.name.trim() || "untitled", input.origin_at, now],
  );
  const id = result.lastInsertId;
  if (id == null) throw new Error("createPlanInstance: missing id");
  for (let i = 0; i < input.activityIds.length; i++) {
    await db.execute(
      `INSERT INTO plan_instance_members (instance_id, activity_id, sort_order)
       VALUES ($1, $2, $3)`,
      [id, input.activityIds[i], i + 1],
    );
  }
  const row = await fetchInstance(id);
  if (!row) throw new Error("createPlanInstance: row missing");
  return row;
}

/** Shift origin and every live member's start and end by the same delta. */
export async function shiftPlanInstance(
  instanceId: number,
  deltaMs: number,
): Promise<void> {
  if (deltaMs === 0) return;
  const db = getDb();
  const instance = await fetchInstance(instanceId);
  if (!instance || instance.deleted_at) return;
  const now = new Date().toISOString();
  const origin = new Date(Date.parse(instance.origin_at) + deltaMs).toISOString();
  await db.execute(
    `UPDATE plan_instances SET origin_at = $1, updated_at = $2 WHERE id = $3`,
    [origin, now, instanceId],
  );
  const members = await listInstanceActivities(instanceId);
  for (const ao of members) {
    const start = new Date(Date.parse(ao.start_at) + deltaMs).toISOString();
    const end =
      ao.end_at === "open"
        ? "open"
        : new Date(Date.parse(ao.end_at) + deltaMs).toISOString();
    await db.execute(
      `UPDATE activity_objects
       SET start_at = $1, end_at = $2, updated_at = $3
       WHERE id = $4 AND deleted_at IS NULL`,
      [start, end, now, ao.id],
    );
  }
}

/** One-way dissolve. Activity objects stay. */
export async function ungroupPlanInstance(instanceId: number): Promise<void> {
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute(
    `DELETE FROM plan_instance_members WHERE instance_id = $1`,
    [instanceId],
  );
  await db.execute(
    `UPDATE plan_instances SET deleted_at = $1, updated_at = $1
     WHERE id = $2 AND deleted_at IS NULL`,
    [now, instanceId],
  );
}

/** Dissolve, then soft-delete the one activity. Others stay as normal AOs. */
export async function ungroupAndDeleteMember(
  activityId: number,
): Promise<void> {
  const instance = await getLiveInstanceForActivity(activityId);
  if (instance) await ungroupPlanInstance(instance.id);
  await softDeleteActivity(activityId);
}

/** Soft-delete every member and the instance. */
export async function deleteWholePlanInstance(instanceId: number): Promise<void> {
  const members = await listInstanceActivities(instanceId);
  for (const ao of members) {
    await softDeleteActivity(ao.id);
  }
  await ungroupPlanInstance(instanceId);
}

export async function wipePlanInstances(): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM plan_instance_members`);
  await db.execute(`DELETE FROM plan_instances`);
}

export async function insertPlanInstanceFromExport(input: {
  uuid: string;
  name: string;
  origin_at: string;
  updated_at: string;
  deleted_at: string | null;
  activityIds: number[];
}): Promise<void> {
  const db = getDb();
  const result = await db.execute(
    `INSERT INTO plan_instances (uuid, name, origin_at, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      input.uuid,
      input.name,
      input.origin_at,
      input.updated_at,
      input.deleted_at,
    ],
  );
  const id = result.lastInsertId;
  if (id == null) throw new Error("insertPlanInstanceFromExport: missing id");
  if (input.deleted_at) return;
  for (let i = 0; i < input.activityIds.length; i++) {
    await db.execute(
      `INSERT INTO plan_instance_members (instance_id, activity_id, sort_order)
       VALUES ($1, $2, $3)`,
      [id, input.activityIds[i], i + 1],
    );
  }
}

export async function replacePlanInstanceByUuid(input: {
  uuid: string;
  name: string;
  origin_at: string;
  updated_at: string;
  deleted_at: string | null;
  activityIds: number[];
}): Promise<void> {
  const current = await getPlanInstanceByUuid(input.uuid);
  if (!current) {
    await insertPlanInstanceFromExport(input);
    return;
  }
  const db = getDb();
  await db.execute(`DELETE FROM plan_instance_members WHERE instance_id = $1`, [
    current.id,
  ]);
  await db.execute(
    `UPDATE plan_instances
     SET name = $1, origin_at = $2, updated_at = $3, deleted_at = $4
     WHERE id = $5`,
    [input.name, input.origin_at, input.updated_at, input.deleted_at, current.id],
  );
  if (input.deleted_at) return;
  for (let i = 0; i < input.activityIds.length; i++) {
    await db.execute(
      `INSERT INTO plan_instance_members (instance_id, activity_id, sort_order)
       VALUES ($1, $2, $3)`,
      [current.id, input.activityIds[i], i + 1],
    );
  }
}

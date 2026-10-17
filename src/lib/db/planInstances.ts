import { getDb } from "./client";
import { ACTIVITY_COLS, tombstoneActivity, type ActivityRow } from "./activities";
import { idOf, runBatch, type RowRef, type Statement } from "./batch";
import { withTags } from "./tags";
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

export async function listAllPlanInstances(): Promise<PlanInstance[]> {
  const db = getDb();
  return db.select<PlanInstance[]>(
    `SELECT ${INSTANCE_COLS} FROM plan_instances ORDER BY id ASC`,
  );
}

/** Every plan's member activity uuids, by plan, each plan in member order. */
export async function listAllPlanMemberUuids(): Promise<
  { instance_id: number; uuid: string }[]
> {
  const db = getDb();
  return db.select(
    `SELECT m.instance_id, a.uuid
     FROM plan_instance_members m
     INNER JOIN activity_objects a ON a.id = m.activity_id
     ORDER BY m.instance_id ASC, m.sort_order ASC, m.activity_id ASC`,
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
  const rows = await db.select<ActivityRow[]>(
    `SELECT ${ACTIVITY_COLS}
     FROM activity_objects
     INNER JOIN plan_instance_members m ON m.activity_id = activity_objects.id
     WHERE m.instance_id = $1 AND activity_objects.deleted_at IS NULL
     ORDER BY m.sort_order ASC, activity_objects.id ASC`,
    [instanceId],
  );
  return withTags(rows);
}

/** Shift origin and every live member's start and end by the same delta, in SQL. */
export async function shiftPlanInstance(
  instanceId: number,
  deltaMs: number,
): Promise<void> {
  if (deltaMs === 0) return;
  // SQLite date maths gives the same text as JS toISOString (ms kept as decimals).
  const by = `${deltaMs > 0 ? "+" : ""}${deltaMs / 1000} seconds`;
  const shifted = (col: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${col}, $1)`;
  const args = [by, new Date().toISOString(), instanceId];
  await runBatch([
    {
      sql: `UPDATE activity_objects
       SET start_at = ${shifted("start_at")},
           end_at = CASE end_at WHEN 'open' THEN 'open' ELSE ${shifted("end_at")} END,
           updated_at = $2
       WHERE deleted_at IS NULL
         AND id IN (SELECT activity_id FROM plan_instance_members WHERE instance_id = $3)
         AND EXISTS (SELECT 1 FROM plan_instances WHERE id = $3 AND deleted_at IS NULL)`,
      args,
    },
    {
      sql: `UPDATE plan_instances SET origin_at = ${shifted("origin_at")}, updated_at = $2
       WHERE id = $3 AND deleted_at IS NULL`,
      args,
    },
  ]);
}

/** Dissolve plans: `instances` is SQL for their ids (args: $1 = stamp, $2 = key). */
function dissolveStatements(instances: string, args: unknown[]): Statement[] {
  return [
    {
      sql: `UPDATE plan_instances SET deleted_at = $1, updated_at = $1
       WHERE deleted_at IS NULL AND id IN (${instances})`,
      args,
    },
    { sql: `DELETE FROM plan_instance_members WHERE instance_id IN (${instances})`, args },
  ];
}

/** One-way dissolve. Activity objects stay. */
export async function ungroupPlanInstance(instanceId: number): Promise<void> {
  await runBatch(dissolveStatements("$2", [new Date().toISOString(), instanceId]));
}

/** Dissolve, then soft-delete the one activity. Others stay as normal AOs. One transaction. */
export async function ungroupAndDeleteMember(
  activityId: number,
): Promise<void> {
  const now = new Date().toISOString();
  await runBatch([
    ...dissolveStatements(
      `SELECT instance_id FROM plan_instance_members WHERE activity_id = $2`,
      [now, activityId],
    ),
    tombstoneActivity(activityId, now),
  ]);
}

/** Soft-delete every live member and dissolve the plan. One transaction. */
export async function deleteWholePlanInstance(instanceId: number): Promise<void> {
  const now = new Date().toISOString();
  await runBatch([
    {
      sql: `UPDATE activity_objects SET deleted_at = $1, updated_at = $1
       WHERE deleted_at IS NULL
         AND id IN (SELECT activity_id FROM plan_instance_members WHERE instance_id = $2)`,
      args: [now, instanceId],
    },
    ...dissolveStatements("$2", [now, instanceId]),
  ]);
}

/** Replace import: delete all plan instances and their member links. */
export const WIPE_PLAN_INSTANCES: Statement[] = [
  { sql: `DELETE FROM plan_instance_members`, args: [] },
  { sql: `DELETE FROM plan_instances`, args: [] },
];

/**
 * Insert the plan (or replace it when `exists`) and link its members in order;
 * keyed by uuid. A deleted plan keeps no members.
 */
export function planWriteStatements(
  input: {
    uuid: string;
    name: string;
    origin_at: string;
    updated_at: string;
    deleted_at: string | null;
    /** Activity ids, or uuids of activities in the same batch. */
    members: RowRef[];
  },
  exists: boolean,
): Statement[] {
  const plan = `(SELECT id FROM plan_instances WHERE uuid = $1)`;
  const head: Statement[] = exists
    ? [
        {
          sql: `DELETE FROM plan_instance_members WHERE instance_id = ${plan}`,
          args: [input.uuid],
        },
        {
          sql: `UPDATE plan_instances
     SET name = $2, origin_at = $3, updated_at = $4, deleted_at = $5
     WHERE uuid = $1`,
          args: [input.uuid, input.name, input.origin_at, input.updated_at, input.deleted_at],
        },
      ]
    : [
        {
          sql: `INSERT INTO plan_instances (uuid, name, origin_at, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5)`,
          args: [input.uuid, input.name, input.origin_at, input.updated_at, input.deleted_at],
        },
      ];
  const members = input.deleted_at ? [] : input.members;
  return [
    ...head,
    ...members.map((activity, i) => ({
      sql: `INSERT INTO plan_instance_members (instance_id, activity_id, sort_order)
       VALUES (${plan}, ${idOf("activity_objects", activity, "$2")}, $3)`,
      args: [input.uuid, activity, i + 1],
    })),
  ];
}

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

/** A live plan with its member activity ids in member order (deleted activities included). */
export interface LivePlan extends PlanInstance {
  member_ids: number[];
}

/** Every live plan with its members: two queries for the whole app. */
export async function listLivePlans(): Promise<LivePlan[]> {
  const db = getDb();
  const [plans, links] = await Promise.all([
    db.select<PlanInstance[]>(
      `SELECT ${INSTANCE_COLS} FROM plan_instances WHERE deleted_at IS NULL ORDER BY id ASC`,
    ),
    db.select<{ instance_id: number; activity_id: number }[]>(
      `SELECT m.instance_id, m.activity_id
       FROM plan_instance_members m
       INNER JOIN plan_instances i ON i.id = m.instance_id
       WHERE i.deleted_at IS NULL
       ORDER BY m.instance_id ASC, m.sort_order ASC, m.activity_id ASC`,
    ),
  ]);
  return plans.map((plan) => ({
    ...plan,
    member_ids: links.filter((l) => l.instance_id === plan.id).map((l) => l.activity_id),
  }));
}

/** The live activities of the plan with this uuid, in member order, and the plan's id. */
export async function listPlanActivities(
  planUuid: string,
): Promise<{ planId: number | null; rows: ActivityObject[] }> {
  const db = getDb();
  const found = await db.select<(ActivityRow & { plan_id: number })[]>(
    `SELECT ${ACTIVITY_COLS}, m.instance_id AS plan_id
     FROM activity_objects
     INNER JOIN plan_instance_members m ON m.activity_id = activity_objects.id
     WHERE m.instance_id = (SELECT id FROM plan_instances WHERE uuid = $1)
       AND activity_objects.deleted_at IS NULL
     ORDER BY m.sort_order ASC, activity_objects.id ASC`,
    [planUuid],
  );
  return {
    planId: found[0]?.plan_id ?? null,
    rows: withTags(found.map(({ plan_id: _, ...row }) => row)),
  };
}

/**
 * Shift origin and every live member's start and end by the same delta, in SQL.
 * Returns the stamp written (null when there was nothing to shift).
 */
export async function shiftPlanInstance(
  instanceId: number,
  deltaMs: number,
): Promise<string | null> {
  if (deltaMs === 0) return null;
  // SQLite date maths gives the same text as JS toISOString (ms kept as decimals).
  const by = `${deltaMs > 0 ? "+" : ""}${deltaMs / 1000} seconds`;
  const shifted = (col: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${col}, $1)`;
  const stamp = new Date().toISOString();
  const args = [by, stamp, instanceId];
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
  return stamp;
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

/** Dissolves one live plan (stamped `stamp`): an undone Insert plan, a redone Ungroup (V3.4 T63). */
export function dissolvePlanStatements(instanceId: number, stamp: string): Statement[] {
  return dissolveStatements("$2", [stamp, instanceId]);
}

/** Moves a live plan's origin (an undone or redone plan shift; its members are patched apart). */
export function planOriginStatement(instanceId: number, originAt: string, stamp: string): Statement {
  return {
    sql: `UPDATE plan_instances SET origin_at = $1, updated_at = $2 WHERE id = $3 AND deleted_at IS NULL`,
    args: [originAt, stamp, instanceId],
  };
}

/** Brings a dissolved plan back with its member links in order (V3.4 T63 Q4). */
export function restorePlanStatements(plan: LivePlan, stamp: string): Statement[] {
  return replacePlanStatements({
    uuid: plan.uuid,
    name: plan.name,
    origin_at: plan.origin_at,
    updated_at: stamp,
    deleted_at: null,
    members: plan.member_ids,
  });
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

/** A plan as the importer and the group insert write it. */
type PlanWriteInput = {
  uuid: string;
  name: string;
  origin_at: string;
  updated_at: string;
  deleted_at: string | null;
  /** Activity ids, or uuids of activities in the same batch. */
  members: RowRef[];
};

const PLAN_BY_UUID = `(SELECT id FROM plan_instances WHERE uuid = $1)`;

/** Link the plan's members in order; a deleted plan keeps no members. */
function planMemberStatements(input: PlanWriteInput): Statement[] {
  const members = input.deleted_at ? [] : input.members;
  return members.map((activity, i) => ({
    sql: `INSERT INTO plan_instance_members (instance_id, activity_id, sort_order)
       VALUES (${PLAN_BY_UUID}, ${idOf("activity_objects", activity, "$2")}, $3)`,
    args: [input.uuid, activity, i + 1],
  }));
}

/** Insert the plan and link its members in order; keyed by uuid. */
export function insertPlanStatements(input: PlanWriteInput): Statement[] {
  return [
    {
      sql: `INSERT INTO plan_instances (uuid, name, origin_at, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5)`,
      args: [input.uuid, input.name, input.origin_at, input.updated_at, input.deleted_at],
    },
    ...planMemberStatements(input),
  ];
}

/** Replace the plan with this uuid: drop its member links, update it, link the members again. */
export function replacePlanStatements(input: PlanWriteInput): Statement[] {
  return [
    {
      sql: `DELETE FROM plan_instance_members WHERE instance_id = ${PLAN_BY_UUID}`,
      args: [input.uuid],
    },
    {
      sql: `UPDATE plan_instances
     SET name = $2, origin_at = $3, updated_at = $4, deleted_at = $5
     WHERE uuid = $1`,
      args: [input.uuid, input.name, input.origin_at, input.updated_at, input.deleted_at],
    },
    ...planMemberStatements(input),
  ];
}

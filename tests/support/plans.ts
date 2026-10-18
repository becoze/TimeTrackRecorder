import { runBatch } from "../../src/lib/db/batch";
import { listActivities } from "../../src/lib/db/activities";
import {
  listAllPlanInstances,
  listLivePlans,
  planWriteStatements,
  type LivePlan,
  type PlanInstance,
} from "../../src/lib/db/planInstances";
import type { ActivityObject } from "../../src/lib/models/types";

/** A live plan over existing activities, in order (the app makes plans by inserting a group). */
export async function createPlan(
  name: string,
  originAt: string,
  activityIds: number[],
): Promise<PlanInstance> {
  const uuid = crypto.randomUUID();
  const stamp = new Date().toISOString();
  await runBatch(
    planWriteStatements(
      { uuid, name, origin_at: originAt, updated_at: stamp, deleted_at: null, members: activityIds },
      false,
    ),
  );
  const plan = (await listAllPlanInstances()).find((p) => p.uuid === uuid);
  if (!plan) throw new Error("createPlan: plan missing");
  return plan;
}

/** The live plan holding this activity, read from the DB (null when none). */
export async function livePlanOf(activityId: number): Promise<LivePlan | null> {
  return (await listLivePlans()).find((p) => p.member_ids.includes(activityId)) ?? null;
}

/** A plan's live activities in member order, read from the DB. */
export async function planActivities(planId: number): Promise<ActivityObject[]> {
  const plan = (await listLivePlans()).find((p) => p.id === planId);
  const live = new Map((await listActivities()).map((a) => [a.id, a]));
  return (plan?.member_ids ?? []).flatMap((id) => live.get(id) ?? []);
}

import { runBatch } from "../../src/lib/db/batch";
import {
  listAllPlanInstances,
  planWriteStatements,
  type PlanInstance,
} from "../../src/lib/db/planInstances";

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

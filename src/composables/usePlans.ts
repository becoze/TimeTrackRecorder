import { computed } from "vue";
import { insertActivityStatements } from "../lib/db/activities";
import { runBatch } from "../lib/db/batch";
import { getGroupById, listLiveMembers } from "../lib/db/groups";
import {
  deleteWholePlanInstance,
  listLivePlans,
  insertPlanStatements,
  listPlanActivities,
  shiftPlanInstance,
  ungroupAndDeleteMember,
  ungroupPlanInstance,
  type LivePlan,
} from "../lib/db/planInstances";
import type { ActivityObject } from "../lib/models/types";
import { copyGroupLanes } from "../lib/timeline/canvasKit/lanePrefs";
import { pickFirstPlaced, planOffsets } from "../lib/timeline/insertPlan";
import { shiftedRow, snapNowIso } from "../lib/timeline/planMath";
import { listStore } from "./listStore";
import { useActivities } from "./useActivities";

/** Live plans (inserted groups on Home) and their members; every plan write goes through here. */
const { rows: plans, error, refresh, load } = listStore(listLivePlans, "plans");

/** Activity id → its live plan. */
const planByActivity = computed(() => {
  const map = new Map<number, LivePlan>();
  for (const plan of plans.value) {
    for (const id of plan.member_ids) map.set(id, plan);
  }
  return map;
});

function linkOf(activityId: number): number | null {
  return planByActivity.value.get(activityId)?.id ?? null;
}

function planOf(activityId: number): LivePlan | null {
  return planByActivity.value.get(activityId) ?? null;
}

/** A plan's live activities in member order. */
function membersOf(planId: number): ActivityObject[] {
  const { activities } = useActivities();
  const plan = plans.value.find((p) => p.id === planId);
  if (!plan) return [];
  const byId = new Map(activities.value.map((a) => [a.id, a]));
  return plan.member_ids.flatMap((id) => byId.get(id) ?? []);
}

function dropPlan(planId: number) {
  plans.value = plans.value.filter((p) => p.id !== planId);
}

/** Move the whole plan by `ms`: one write; memory mirrors what the DB did. */
async function shift(planId: number, ms: number): Promise<void> {
  const stamp = await shiftPlanInstance(planId, ms);
  const plan = plans.value.find((p) => p.id === planId);
  if (stamp == null || !plan) return;
  plans.value = plans.value.map((p) =>
    p.id === planId
      ? { ...p, origin_at: new Date(Date.parse(p.origin_at) + ms).toISOString(), updated_at: stamp }
      : p,
  );
  useActivities().upsertRows(membersOf(planId).map((a) => shiftedRow(a, ms, stamp)));
}

/** One-way dissolve; the activities stay. */
async function ungroup(planId: number): Promise<void> {
  await ungroupPlanInstance(planId);
  dropPlan(planId);
}

/** Dissolve the activity's plan and delete only that activity. */
async function deleteOne(activityId: number): Promise<void> {
  const planId = linkOf(activityId);
  await ungroupAndDeleteMember(activityId);
  if (planId != null) dropPlan(planId);
  useActivities().dropRows([activityId]);
}

/** Delete every member and dissolve the plan. */
async function deleteAll(planId: number): Promise<void> {
  const memberIds = plans.value.find((p) => p.id === planId)?.member_ids ?? [];
  await deleteWholePlanInstance(planId);
  dropPlan(planId);
  useActivities().dropRows(memberIds);
}

/**
 * Copy a group onto Home at snapped now: its activities (with tags) and the plan
 * linking them, in one transaction; lanes follow the sandbox. Returns the activity to select.
 */
async function insertGroup(groupId: number): Promise<ActivityObject> {
  const group = await getGroupById(groupId);
  if (!group || group.deleted_at) throw new Error("Group not found");
  const members = await listLiveMembers(groupId);
  if (members.length === 0) throw new Error("Group has no members");

  const origin = snapNowIso();
  const now = new Date().toISOString();
  const planUuid = crypto.randomUUID();
  const name = group.name.trim() || "untitled";
  const placed = planOffsets(members, origin).map((p) => ({ ...p, uuid: crypto.randomUUID() }));
  await runBatch([
    ...placed.flatMap((p) =>
      insertActivityStatements({
        uuid: p.uuid,
        topic: p.member.topic,
        colour: p.member.colour,
        start_at: p.start,
        end_at: p.end,
        note: p.member.note,
        start_col: p.member.start_col,
        end_col: p.member.end_col,
        turn_min: p.member.turn_min,
        category_ids: p.member.category_ids,
        updated_at: now,
        deleted_at: null,
      }),
    ),
    ...insertPlanStatements({
      uuid: planUuid,
      name,
      origin_at: origin,
      updated_at: now,
      deleted_at: null,
      members: placed.map((p) => p.uuid),
    }),
  ]);

  const lanes = copyGroupLanes(placed.map((p) => ({ memberUuid: p.member.uuid, activityUuid: p.uuid })));
  const { planId, rows } = await listPlanActivities(planUuid);
  if (planId == null) throw new Error("Inserted plan missing");
  useActivities().upsertRows(rows);
  plans.value = [
    ...plans.value,
    { id: planId, uuid: planUuid, name, origin_at: origin, updated_at: now, deleted_at: null, member_ids: rows.map((r) => r.id) },
  ];

  const firstUuid = pickFirstPlaced(
    placed.map((p) => ({
      key: p.uuid,
      offset: p.member.offset_min,
      lane: lanes.get(p.uuid) ?? null,
      sort: p.member.sort_order ?? p.member.id,
    })),
  );
  const first = rows.find((r) => r.uuid === firstUuid);
  if (!first) throw new Error("Inserted activity missing");
  return first;
}

export function usePlans() {
  return {
    plans,
    error,
    load,
    refresh,
    linkOf,
    planOf,
    membersOf,
    shift,
    ungroup,
    deleteOne,
    deleteAll,
    insertGroup,
  };
}

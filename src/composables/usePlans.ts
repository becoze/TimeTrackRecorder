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
import { pickFirstPlaced, planOffsets } from "../lib/timeline/insertPlan";
import { shiftedRow, snapNowIso } from "../lib/timeline/planMath";
import { listStore } from "./listStore";
import { useActivities } from "./useActivities";
import { HOME_HISTORY, recordStep } from "./canvasHistory";
import { endSession, holdStep, registerPlanMirror } from "./positionSession";
import type { RowChange, Step } from "../lib/history/step";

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

registerPlanMirror({
  get: (id) => plans.value.find((p) => p.id === id),
  lay: (id, fields) => {
    plans.value = plans.value.map((p) => (p.id === id ? { ...p, ...fields } : p));
  },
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

/** Rows deleted by a plan write, as history changes. */
function deletedRows(rows: ActivityObject[]): RowChange[] {
  return rows.map((r) => ({ table: "activity", id: r.id, before: r, after: null }));
}

/** An undo or redo wrote these plans (V3.4 T63): replace by id or add, and drop the dissolved. */
function mirror(upserts: LivePlan[], dropIds: number[]) {
  const gone = new Set([...dropIds, ...upserts.map((p) => p.id)]);
  plans.value = [...plans.value.filter((p) => !gone.has(p.id)), ...upserts].sort((a, b) => a.id - b.id);
}

/** Move the whole plan by `ms`: one write; memory mirrors what the DB did. */
async function shift(planId: number, ms: number): Promise<void> {
  await endSession();
  const stamp = await shiftPlanInstance(planId, ms);
  const plan = plans.value.find((p) => p.id === planId);
  if (stamp == null || !plan) return;
  recordStep(HOME_HISTORY, shiftHere(plan, ms, stamp));
}

/** The plan and its members moved by `ms` in the stores, stamped `stamp` (or as they were), as a step. */
function shiftHere(plan: LivePlan, ms: number, stamp: string | null): Step {
  const moved = { ...plan, origin_at: new Date(Date.parse(plan.origin_at) + ms).toISOString(), updated_at: stamp ?? plan.updated_at };
  plans.value = plans.value.map((p) => (p.id === plan.id ? moved : p));
  const before = membersOf(plan.id);
  const after = before.map((a) => shiftedRow(a, ms, stamp ?? a.updated_at));
  useActivities().upsertRows(after);
  return {
    rows: before.map((a, i) => ({ table: "activity", id: a.id, before: a, after: after[i] })),
    plans: [{ id: plan.id, before: plan, after: moved }],
    hint: null,
  };
}

/**
 * A plan member moved on the canvas (V3.4 T68): the whole plan shifts by `ms`, held. It is part of
 * the position session of `ownerId`, the member the user moves, with any columns of its own.
 */
function holdShift(planId: number, ms: number, ownerId: number) {
  const plan = plans.value.find((p) => p.id === planId);
  if (!plan || ms === 0) return;
  holdStep(HOME_HISTORY, `activity:${ownerId}`, shiftHere(plan, ms, null));
}

/** One-way dissolve; the activities stay. */
async function ungroup(planId: number): Promise<void> {
  await endSession();
  const plan = plans.value.find((p) => p.id === planId) ?? null;
  await ungroupPlanInstance(planId);
  dropPlan(planId);
  if (plan) recordStep(HOME_HISTORY, { rows: [], plans: [{ id: planId, before: plan, after: null }], hint: null });
}

/** Dissolve the activity's plan and delete only that activity. */
async function deleteOne(activityId: number): Promise<void> {
  await endSession();
  const plan = planOf(activityId);
  const row = useActivities().activities.value.find((a) => a.id === activityId);
  await ungroupAndDeleteMember(activityId);
  if (plan) dropPlan(plan.id);
  useActivities().dropRows([activityId]);
  recordStep(HOME_HISTORY, {
    rows: row ? deletedRows([row]) : [],
    plans: plan ? [{ id: plan.id, before: plan, after: null }] : [],
    hint: null,
  });
}

/** Delete every member and dissolve the plan. */
async function deleteAll(planId: number): Promise<void> {
  await endSession();
  const plan = plans.value.find((p) => p.id === planId) ?? null;
  const rows = membersOf(planId);
  await deleteWholePlanInstance(planId);
  dropPlan(planId);
  useActivities().dropRows(plan?.member_ids ?? []);
  if (plan) recordStep(HOME_HISTORY, { rows: deletedRows(rows), plans: [{ id: planId, before: plan, after: null }], hint: null });
}

/**
 * Copy a group onto Home at snapped now: its activities (with tags) and the plan
 * linking them, in one transaction; lanes follow the sandbox. Returns the activity to select.
 */
async function insertGroup(groupId: number): Promise<ActivityObject> {
  await endSession();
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
        start_slot: p.member.start_slot,
        end_slot: p.member.end_slot,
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

  const { planId, rows } = await listPlanActivities(planUuid);
  if (planId == null) throw new Error("Inserted plan missing");
  useActivities().upsertRows(rows);
  const plan: LivePlan = { id: planId, uuid: planUuid, name, origin_at: origin, updated_at: now, deleted_at: null, member_ids: rows.map((r) => r.id) };
  plans.value = [...plans.value, plan];
  recordStep(HOME_HISTORY, {
    rows: rows.map((r) => ({ table: "activity", id: r.id, before: null, after: r })),
    plans: [{ id: planId, before: null, after: plan }],
    hint: null,
  });

  const firstUuid = pickFirstPlaced(
    placed.map((p) => ({
      key: p.uuid,
      offset: p.member.offset_min,
      lane: p.member.start_col,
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
    holdShift,
    ungroup,
    deleteOne,
    deleteAll,
    insertGroup,
    mirror,
  };
}

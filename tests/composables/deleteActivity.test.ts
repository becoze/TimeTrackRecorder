// The one delete action (V3.4 T70 Q13): the property editor's three paths and the member pane's,
// shared with the station menus. Each writes through its store, the store mirrors the DB, the toast
// names what went; a failure throws and shows no toast.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { createPlan } from "../support/plans";
import { failNextBatchAt } from "../support/tauriCore";
import { createActivity, listActivities } from "../../src/lib/db/activities";
import { listLiveMembers } from "../../src/lib/db/groups";
import { listLivePlans } from "../../src/lib/db/planInstances";
import { deleteActivity, deleteMember } from "../../src/composables/deleteActivity";
import { DELETE_TOAST, showDeleteFailed } from "../../src/composables/deleteToast";
import { useActivities } from "../../src/composables/useActivities";
import { useCategories } from "../../src/composables/useCategories";
import { useGroupMembers } from "../../src/composables/useGroupMembers";
import { useGroupTemplates } from "../../src/composables/useGroupTemplates";
import { usePlans } from "../../src/composables/usePlans";
import { useTemplates } from "../../src/composables/useTemplates";
import { useToasts } from "../../src/composables/useToasts";

const S = "2026-01-01T00:00:00.000Z";
const M = "2026-01-01T01:00:00.000Z";
const E = "2026-01-01T02:00:00.000Z";

const toasts = useToasts();
const deleteToast = () => toasts.toasts.value.find((t) => t.id === DELETE_TOAST) ?? null;

/** Two activities in a plan and one alone, both stores loaded. */
async function seed() {
  const a = await createActivity({ start_at: S, end_at: M, topic: "A" });
  const b = await createActivity({ start_at: M, end_at: E, topic: "B" });
  const alone = await createActivity({ start_at: S, end_at: E, topic: "Alone" });
  const p = await createPlan("Plan", S, [a.id, b.id]);
  await Promise.all([useActivities().refresh(), usePlans().refresh()]);
  return { a, b, alone, p };
}

async function expectStoresMatchDb() {
  expect(useActivities().activities.value).toEqual(await listActivities());
  expect(usePlans().plans.value).toEqual(await listLivePlans());
}

beforeEach(async () => {
  await freshDb();
  await useActivities().select(null);
  toasts.dismiss(DELETE_TOAST);
});

describe("deleteActivity", () => {
  test("an activity alone: it goes, the toast names it", async () => {
    const { alone, a, b } = await seed();
    await deleteActivity(alone.id);
    expect(useActivities().activities.value.map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
    expect(deleteToast()).toMatchObject({ kind: "success", title: "Deleted", description: "Activity “Alone”" });
    await expectStoresMatchDb();
  });

  test("a plan member, only this one: the plan dissolves, the other member stays", async () => {
    const { a, b, alone } = await seed();
    await deleteActivity(a.id, "one");
    expect(useActivities().activities.value.map((r) => r.id).sort()).toEqual([b.id, alone.id].sort());
    expect(usePlans().plans.value).toEqual([]);
    expect(deleteToast()?.description).toBe("Activity “A”");
    await expectStoresMatchDb();
  });

  test("a plan member, the whole plan: every member goes, the toast counts them", async () => {
    const { a, alone } = await seed();
    await deleteActivity(a.id, "all");
    expect(useActivities().activities.value.map((r) => r.id)).toEqual([alone.id]);
    expect(usePlans().plans.value).toEqual([]);
    expect(deleteToast()?.description).toBe("Plan “Plan” · 2 activities");
    await expectStoresMatchDb();
  });

  test("a plan member with the plain choice deletes only itself, as the editor did", async () => {
    const { a, b } = await seed();
    await deleteActivity(a.id);
    expect(useActivities().activities.value.some((r) => r.id === b.id)).toBe(true);
    expect(usePlans().plans.value).toEqual([]);
  });

  test("a failed write throws, keeps the row and shows no toast", async () => {
    const { alone } = await seed();
    failNextBatchAt(0);
    await expect(deleteActivity(alone.id)).rejects.toThrow();
    expect(useActivities().activities.value.some((r) => r.id === alone.id)).toBe(true);
    expect(deleteToast()).toBeNull();
    await expectStoresMatchDb();
  });

  test("a failure shown from the canvas is an error toast", () => {
    showDeleteFailed(new Error("disk full"));
    expect(deleteToast()).toMatchObject({ kind: "error", title: "Delete failed", description: "disk full" });
  });
});

describe("deleteMember", () => {
  test("the member goes, the toast names it", async () => {
    await Promise.all([useActivities().refresh(), useTemplates().refresh(), useCategories().refresh(), useGroupTemplates().refresh()]);
    const group = await useGroupTemplates().create();
    const m = useGroupMembers();
    await m.load(group.id);
    const row = await m.create({ offset_min: 0, duration_min: 15 });
    await m.update(row.id, { topic: "Warm up" });
    await deleteMember(row.id);
    expect(m.rows.value).toEqual([]);
    expect(await listLiveMembers(group.id)).toEqual([]);
    expect(deleteToast()?.description).toBe("Member “Warm up”");
  });
});

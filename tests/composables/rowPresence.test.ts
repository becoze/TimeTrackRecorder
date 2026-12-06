// Rows entering and leaving a canvas (V3.4 T70 Q14): the stores tell the canvas under each history
// key when a row starts or stops being live (a delete, an Insert plan, a new member, an undo or redo of
// either), and never for a drawn row (it grows from where it was drawn, Q14b).
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { createPlan } from "../support/plans";
import { createActivity } from "../../src/lib/db/activities";
import { createGroup, insertMember, updateGroupName } from "../../src/lib/db/groups";
import { HOME_HISTORY, clearAllHistories, groupHistory } from "../../src/composables/canvasHistory";
import { onRowPresence, type PresenceChange } from "../../src/composables/rowPresence";
import { useActivities } from "../../src/composables/useActivities";
import { useCanvasHistory } from "../../src/composables/useCanvasHistory";
import { useCategories } from "../../src/composables/useCategories";
import { useGroupMembers } from "../../src/composables/useGroupMembers";
import { useGroupTemplates } from "../../src/composables/useGroupTemplates";
import { usePlans } from "../../src/composables/usePlans";
import { useTemplates } from "../../src/composables/useTemplates";

const S = "2026-01-01T09:00:00.000Z";
const M = "2026-01-01T10:00:00.000Z";
const E = "2026-01-01T11:00:00.000Z";
const H = useCanvasHistory();

/** Everything told under `key` while `run` runs. */
async function told(key: string, run: () => Promise<unknown>): Promise<PresenceChange[]> {
  const heard: PresenceChange[] = [];
  const stop = onRowPresence(key, (c) => heard.push(c));
  try {
    await run();
  } finally {
    stop();
  }
  return heard;
}

async function syncHome() {
  await Promise.all([useActivities().refresh(), usePlans().refresh(), useCategories().refresh()]);
}

beforeEach(async () => {
  await freshDb();
  clearAllHistories();
  await useActivities().select(null);
  await syncHome();
});

describe("Home", () => {
  test("a delete leaves; its undo enters; the redo leaves again", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "A" });
    await syncHome();
    expect(await told(HOME_HISTORY, () => useActivities().remove(a.id))).toEqual([{ entered: [], left: [a.id] }]);
    expect(await told(HOME_HISTORY, () => H.undo(HOME_HISTORY))).toEqual([{ entered: [a.id], left: [] }]);
    expect(await told(HOME_HISTORY, () => H.redo(HOME_HISTORY))).toEqual([{ entered: [], left: [a.id] }]);
  });

  test("a drawn row tells nothing; the undo of its draw leaves", async () => {
    const heard = await told(HOME_HISTORY, async () => {
      const row = await useActivities().create({ start_at: S, end_at: E, start_col: 0 });
      await useActivities().update(row.id, { topic: "Kept" }); // past the silent discard
    });
    expect(heard).toEqual([]);
    const id = useActivities().activities.value[0].id;
    await H.undo(HOME_HISTORY); // the topic
    expect(await told(HOME_HISTORY, () => H.undo(HOME_HISTORY))).toEqual([{ entered: [], left: [id] }]);
  });

  test("the silent discard of an empty drawn row leaves", async () => {
    const row = await useActivities().create({ start_at: S, end_at: E, start_col: 0 });
    expect(await told(HOME_HISTORY, () => useActivities().select(null))).toEqual([{ entered: [], left: [row.id] }]);
  });

  test("the whole plan's delete: every member leaves at once", async () => {
    const a = await createActivity({ start_at: S, end_at: M, topic: "A" });
    const b = await createActivity({ start_at: M, end_at: E, topic: "B" });
    const p = await createPlan("Plan", S, [a.id, b.id]);
    await syncHome();
    const heard = await told(HOME_HISTORY, () => usePlans().deleteAll(p.id));
    expect(heard).toHaveLength(1);
    expect(heard[0].left.sort()).toEqual([a.id, b.id].sort());
  });

  test("Insert plan enters its new rows; a plan shift moves rows already there and tells nothing", async () => {
    const g = await createGroup();
    await updateGroupName(g.id, "Morning");
    await insertMember(g.id, { topic: "Run", colour: "#111111", note: null, category_ids: [], offset_min: 0, duration_min: 30 });
    const heard = await told(HOME_HISTORY, () => usePlans().insertGroup(g.id));
    expect(heard).toEqual([{ entered: useActivities().activities.value.map((r) => r.id), left: [] }]);
    const plan = usePlans().plans.value[0];
    expect(await told(HOME_HISTORY, () => usePlans().shift(plan.id, 15 * 60_000))).toEqual([]);
  });

  test("nothing is told to another canvas", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "A" });
    await syncHome();
    expect(await told(groupHistory(1), () => useActivities().remove(a.id))).toEqual([]);
  });
});

describe("a group's sandbox", () => {
  async function openGroup() {
    await Promise.all([useTemplates().refresh(), useGroupTemplates().refresh()]);
    const group = await useGroupTemplates().create();
    await useGroupMembers().load(group.id);
    return group;
  }
  const blank = (offset: number) => ({ topic: "Run", colour: "#123456", note: null, category_ids: [] as number[], offset_min: offset, duration_min: 30 });

  test("a new member and a pomodoro enter; a drawn one tells nothing", async () => {
    const g = await openGroup();
    const key = groupHistory(g.id);
    const m = useGroupMembers();
    let one = 0;
    expect(await told(key, async () => (one = (await m.insert(blank(0))).id))).toEqual([{ entered: [one], left: [] }]);
    let ids: number[] = [];
    expect(await told(key, async () => (ids = (await m.addPomodoro([blank(60), blank(90)])).map((r) => r.id)))).toEqual([{ entered: ids, left: [] }]);
    expect(await told(key, () => m.create({ offset_min: 200, duration_min: 15 }))).toEqual([]);
  });

  test("a delete leaves; its undo enters", async () => {
    const g = await openGroup();
    const key = groupHistory(g.id);
    const m = useGroupMembers();
    const row = await m.insert(blank(0));
    expect(await told(key, () => m.remove(row.id))).toEqual([{ entered: [], left: [row.id] }]);
    expect(await told(key, () => H.undo(key))).toEqual([{ entered: [row.id], left: [] }]);
  });
});

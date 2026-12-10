// The main lane before a sub-lane (V3.4 T75 Q6 – Q11): when a change leaves a Line beside an empty
// centre, it moves to the centre in the same batch and undo step as the change, its stamp moved.
// The triggers: a position session's end, an editor time change, a delete; on Home and in the sandbox.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { callsOf } from "../support/ipcLog";
import { createActivity, listActivities } from "../../src/lib/db/activities";
import { insertMember, listLiveMembers } from "../../src/lib/db/groups";
import { listLivePlans } from "../../src/lib/db/planInstances";
import { HOME_HISTORY, clearAllHistories, groupHistory } from "../../src/composables/canvasHistory";
import { endSession } from "../../src/composables/positionSession";
import { useActivities } from "../../src/composables/useActivities";
import { useCanvasHistory } from "../../src/composables/useCanvasHistory";
import { useGroupMembers } from "../../src/composables/useGroupMembers";
import { useGroupTemplates } from "../../src/composables/useGroupTemplates";
import { usePlans } from "../../src/composables/usePlans";

const H = useCanvasHistory();
const at = (hh: string) => `2026-01-01T${hh}:00.000Z`;
const steps = (key = HOME_HISTORY) => H.historyOf(key).entries.length;

async function homeMatchesDb() {
  expect(useActivities().activities.value).toEqual(await listActivities());
  expect(usePlans().plans.value).toEqual(await listLivePlans());
}

const slotsOf = async (id: number) => {
  const r = (await listActivities()).find((x) => x.id === id)!;
  return [r.start_slot, r.end_slot];
};

/** A centre Line 09:00–10:00 and one beside it, right, 09:30–10:30, both in column 0. */
async function pair() {
  const a = await createActivity({ start_at: at("09:00"), end_at: at("10:00"), topic: "A", start_col: 0, end_col: 0 });
  const b = await createActivity({ start_at: at("09:30"), end_at: at("10:30"), topic: "B", start_col: 0, end_col: 0, start_slot: 1, end_slot: 1 });
  await Promise.all([useActivities().refresh(), usePlans().refresh()]);
  return { a, b };
}

beforeEach(async () => {
  await endSession();
  await freshDb();
  clearAllHistories();
  await useActivities().select(null);
});

describe("Home", () => {
  test("a delete frees the centre: the Line beside it moves in, one batch, one step, stamped; undo puts both back", async () => {
    const { a, b } = await pair();
    expect(await callsOf(() => useActivities().remove(a.id))).toEqual(["db_batch"]);
    expect(await slotsOf(b.id)).toEqual([0, 0]);
    expect((await listActivities())[0].updated_at > b.updated_at).toBe(true);
    expect(steps()).toBe(1);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect(await slotsOf(a.id)).toEqual([0, 0]);
    expect(await slotsOf(b.id)).toEqual([1, 1]);
    await homeMatchesDb();
    await H.redo(HOME_HISTORY);
    expect(await slotsOf(b.id)).toEqual([0, 0]);
    await homeMatchesDb();
  });

  test("an editor time change moving the centre Line away: the same, in its step (Q9, Q10)", async () => {
    const { a, b } = await pair();
    await useActivities().update(a.id, { start_at: at("11:00"), end_at: at("12:00") });
    expect(await slotsOf(b.id)).toEqual([0, 0]);
    expect(steps()).toBe(1);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect(await slotsOf(b.id)).toEqual([1, 1]);
    expect((await listActivities()).find((r) => r.id === a.id)?.start_at).toBe(at("09:00"));
    await homeMatchesDb();
  });

  test("a position session moving it away: in the session's one batch and one step", async () => {
    const { a, b } = await pair();
    useActivities().hold(a.id, { start_at: at("11:00"), end_at: at("12:00") });
    expect(await callsOf(() => endSession())).toEqual(["db_batch"]);
    expect(await slotsOf(b.id)).toEqual([0, 0]);
    expect(steps()).toBe(1);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect(await slotsOf(b.id)).toEqual([1, 1]);
    await homeMatchesDb();
  });

  test("the silent discard of an empty new Line frees its centre too, unrecorded like the discard (Q9)", async () => {
    const b = await createActivity({ start_at: at("09:30"), end_at: at("10:30"), topic: "B", start_col: 0, end_col: 0, start_slot: 1, end_slot: 1 });
    await useActivities().refresh();
    const drawn = await useActivities().create({ start_at: at("09:00"), end_at: at("10:00"), start_col: 0, end_col: 0 });
    expect([drawn.start_slot, drawn.end_slot]).toEqual([0, 0]); // the centre free over it (Q2)
    await useActivities().select(null);
    expect(await slotsOf(b.id)).toEqual([0, 0]);
    expect(steps()).toBe(0);
    await homeMatchesDb();
  });

  test("a change that frees nothing writes as before", async () => {
    const { a, b } = await pair();
    expect(await callsOf(() => useActivities().update(a.id, { start_at: at("09:10") }))).toEqual(["select"]);
    expect(await slotsOf(b.id)).toEqual([1, 1]);
    expect(await callsOf(() => useActivities().remove(b.id))).toEqual(["db_batch"]);
    await homeMatchesDb();
  });
});

describe("the sandbox", () => {
  async function openGroup() {
    await useGroupTemplates().refresh();
    const g = await useGroupTemplates().create();
    const base = { colour: "#111111", note: null, category_ids: [], start_col: 0, end_col: 0, duration_min: 30 };
    await insertMember(g.id, { ...base, topic: "Run", offset_min: 0 });
    await insertMember(g.id, { ...base, topic: "Rest", offset_min: 15, start_slot: -1, end_slot: -1 });
    await useGroupMembers().load(g.id);
    await useGroupMembers().refresh(); // ids restart with each fresh DB: the open group is read again
    const [run, rest] = useGroupMembers().rows.value;
    return { g, run, rest };
  }
  const memberSlots = async (g: number, id: number) => {
    const m = (await listLiveMembers(g)).find((x) => x.id === id)!;
    return [m.start_slot, m.end_slot];
  };

  test("a member delete: the one beside it moves in, in the group's step; undo puts it back", async () => {
    const { g, run, rest } = await openGroup();
    await useGroupMembers().remove(run.id);
    expect(await memberSlots(g.id, rest.id)).toEqual([0, 0]);
    expect(steps(groupHistory(g.id))).toBe(1);
    expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(g.id));
    await H.undo(groupHistory(g.id));
    expect(await memberSlots(g.id, rest.id)).toEqual([-1, -1]);
    expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(g.id));
  });

  test("a member's session moving it away: the same, one batch", async () => {
    const { g, run, rest } = await openGroup();
    useGroupMembers().hold(run.id, { offset_min: 60 });
    expect(await callsOf(() => endSession())).toEqual(["db_batch"]);
    expect(await memberSlots(g.id, rest.id)).toEqual([0, 0]);
    expect(steps(groupHistory(g.id))).toBe(1);
    expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(g.id));
  });
});

// Canvas position sessions (V3.4 T68): moves of one selected row are held in the stores and saved
// once, as one batch and one undo step, when the user stops moving it. Each test starts from a
// fresh DB, empty histories and no open session.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { callsOf } from "../support/ipcLog";
import { failNextBatchAt } from "../support/tauriCore";
import { createPlan } from "../support/plans";
import { createActivity, listActivities } from "../../src/lib/db/activities";
import { insertMember, listAllGroups, listLiveMembers } from "../../src/lib/db/groups";
import { listLivePlans } from "../../src/lib/db/planInstances";
import { HOME_HISTORY, clearAllHistories, groupHistory } from "../../src/composables/canvasHistory";
import { endSession, mayClose, sessionPending } from "../../src/composables/positionSession";
import { useActivities } from "../../src/composables/useActivities";
import { useCanvasHistory } from "../../src/composables/useCanvasHistory";
import { useGroupMembers } from "../../src/composables/useGroupMembers";
import { useGroupTemplates } from "../../src/composables/useGroupTemplates";
import { usePlans } from "../../src/composables/usePlans";
import { useToasts } from "../../src/composables/useToasts";
import { nameText } from "../../src/lib/history/stepName";

const S = "2026-01-01T09:00:00.000Z";
const E = "2026-01-01T10:00:00.000Z";
const H = useCanvasHistory();

/** `iso` moved by `min` minutes. */
const by = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();
const names = (key = HOME_HISTORY) => H.historyOf(key).entries.map((e) => nameText(e.value.name));

async function homeMatchesDb() {
  expect(useActivities().activities.value).toEqual(await listActivities());
  expect(usePlans().plans.value).toEqual(await listLivePlans());
}

async function seed(topic = "R") {
  const a = await createActivity({ start_at: S, end_at: E, topic, start_col: 0, end_col: 0 });
  await Promise.all([useActivities().refresh(), usePlans().refresh()]);
  return a;
}

/** One ▲ / ▼ click or one drop: the activity moved by `min` from where the store holds it. */
function nudge(id: number, min: number) {
  const a = useActivities().activities.value.find((r) => r.id === id)!;
  useActivities().hold(id, { start_at: by(a.start_at, min), end_at: by(a.end_at, min) });
}

beforeEach(async () => {
  await endSession(); // a session a failed test left open
  await freshDb();
  clearAllHistories();
  await useActivities().select(null);
});

describe("one session, one write, one step (Q1, Q10)", () => {
  test("20 moves: shown at once, nothing written until the end, then one batch and one step", async () => {
    const a = await seed();
    const calls = await callsOf(async () => {
      for (let i = 0; i < 20; i++) nudge(a.id, 1);
    });
    expect(calls).toEqual([]);
    expect(useActivities().activities.value[0].start_at).toBe(by(S, 20));
    expect((await listActivities())[0].start_at).toBe(S); // the database lags (CP-28)
    expect(names()).toEqual(['Move +20 min for "R"']); // the live row (Q10)
    expect(sessionPending()).toBe(true);
    expect(await callsOf(() => endSession())).toEqual(["db_batch"]);
    expect(sessionPending()).toBe(false);
    expect(names()).toEqual(['Move +20 min for "R"']);
    await homeMatchesDb(); // the stamp too
  });

  test("moves and a sideways drop of the same activity are one step", async () => {
    const a = await seed();
    nudge(a.id, 5);
    useActivities().hold(a.id, { start_col: 1, end_col: 1 });
    nudge(a.id, 5);
    await endSession();
    expect(names()).toHaveLength(1);
    const [row] = await listActivities();
    expect([row.start_at, row.start_col, row.end_col]).toEqual([by(S, 10), 1, 1]);
    await homeMatchesDb();
  });

  test("moved away and back: no write, no step (Q9)", async () => {
    const a = await seed();
    nudge(a.id, 5);
    nudge(a.id, -5);
    expect(await callsOf(() => endSession())).toEqual([]);
    expect(names()).toEqual([]);
    await homeMatchesDb();
  });

  test("moving another activity ends the first session: two steps", async () => {
    const a = await seed("A");
    const b = await seed("B");
    nudge(a.id, 5);
    nudge(b.id, 10);
    await endSession();
    expect(names()).toEqual(['Move +5 min for "A"', 'Move +10 min for "B"']);
    await homeMatchesDb();
  });

  test("a junction moved as a whole: every member in one batch and one step, named for it, undone as one (T65, CP-31)", async () => {
    const a = await seed("A");
    const b = await createActivity({ start_at: E, end_at: by(E, 60), topic: "B", start_col: 0, end_col: 0 });
    await useActivities().refresh();
    const hint = { verb: "junction" as const, ownerId: a.id, station: "end" as const };
    const move = (min: number) =>
      useActivities().holdMany([{ id: a.id, patch: { end_at: by(E, min) } }, { id: b.id, patch: { start_at: by(E, min) } }], a.id, hint);
    const calls = await callsOf(async () => {
      move(-1);
      move(-3);
      await endSession();
    });
    expect(calls).toEqual(["db_batch"]);
    expect(names()).toEqual(['Junction "A" / "B" −3 min']);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect((await listActivities()).map((r) => [r.end_at, r.start_at])).toEqual([[E, S], [by(E, 60), E]]);
    await homeMatchesDb();
  });

  test("a new hold while the save is in flight keeps the newer value", async () => {
    const a = await seed();
    nudge(a.id, 5);
    const first = endSession();
    nudge(a.id, 5); // the same row picked again before the first save landed
    await first;
    expect(useActivities().activities.value[0].start_at).toBe(by(S, 10));
    await endSession();
    expect((await listActivities())[0].start_at).toBe(by(S, 10));
    expect(names()).toEqual(['Move +5 min for "R"', 'Move +5 min for "R"']);
    await homeMatchesDb();
  });
});

describe("what ends a session saves it first (rules 7, 8)", () => {
  test("a store write: the session is its own step, before the edit", async () => {
    const a = await seed();
    nudge(a.id, 15);
    await useActivities().update(a.id, { topic: "Typed" });
    expect(names()).toEqual(['Move +15 min for "R"', 'Rename to "Typed" for "R"']);
    const [row] = await listActivities();
    expect([row.start_at, row.topic]).toEqual([by(S, 15), "Typed"]);
    await homeMatchesDb();
  });

  test("Doing play, and a delete: saved first, so undoing the delete brings it back where it was moved (Q11)", async () => {
    const a = await createActivity({ start_at: by(new Date().toISOString(), -120), end_at: by(new Date().toISOString(), -60), topic: "R", start_col: 0, end_col: 0 });
    await useActivities().refresh();
    nudge(a.id, 10);
    await useActivities().startDoing(a.id, { inPlan: false });
    expect(names()).toEqual(['Move +10 min for "R"']); // Doing records nothing (T63 Q1)
    useActivities().hold(a.id, { start_at: by(a.start_at, 15) }); // a Doing's start; its end stays open
    await useActivities().remove(a.id);
    expect(names()).toHaveLength(3);
    await H.undo(HOME_HISTORY);
    expect((await listActivities())[0].start_at).toBe(by(a.start_at, 15));
    await homeMatchesDb();
  });

  test("undo saves the session, then undoes it", async () => {
    const a = await seed();
    for (let i = 0; i < 3; i++) nudge(a.id, 1);
    expect(await callsOf(() => H.undo(HOME_HISTORY))).toEqual(["db_batch", "db_batch"]);
    expect((await listActivities())[0].start_at).toBe(S);
    expect(H.historyOf(HOME_HISTORY).cursor).toBe(0);
    await H.redo(HOME_HISTORY);
    expect((await listActivities())[0].start_at).toBe(by(S, 3));
    await homeMatchesDb();
  });

  test("a history jump saves the session first", async () => {
    const a = await seed();
    await useActivities().update(a.id, { topic: "T" });
    nudge(a.id, 30);
    await H.moveTo(HOME_HISTORY, 1);
    expect(names()).toEqual(['Rename to "T" for "R"', 'Move +30 min for "T"']);
    expect((await listActivities())[0].start_at).toBe(S);
    await homeMatchesDb();
  });
});

describe("a failed save is put back (Q8)", () => {
  test("the stores go back, the live row goes, an error toast shows", async () => {
    const a = await seed();
    nudge(a.id, 10);
    useActivities().hold(a.id, { start_col: 2, end_col: 2 });
    failNextBatchAt(0);
    expect(await endSession()).toBe(false);
    expect(names()).toEqual([]);
    await homeMatchesDb();
    expect(useToasts().toasts.value[0]).toMatchObject({ kind: "error", title: "Moves not saved" });
  });

  test("a close waits for the save; a failed one keeps the window open once (Q6)", async () => {
    const a = await seed();
    nudge(a.id, 10);
    expect(await mayClose()).toBe(true);
    expect((await listActivities())[0].start_at).toBe(by(S, 10));
    nudge(a.id, 10);
    failNextBatchAt(0);
    expect(await mayClose()).toBe(false);
    expect(await mayClose()).toBe(true); // the second close quits without the moves
    expect(await mayClose()).toBe(true);
  });
});

describe("plans and the sandbox", () => {
  /** A group with one member, open in the sandbox. Ids restart with each fresh DB, so the open group is read again. */
  async function openGroupWithMember() {
    await useGroupTemplates().refresh();
    const g = await useGroupTemplates().create();
    await insertMember(g.id, { topic: "Run", colour: "#111111", note: null, category_ids: [], offset_min: 0, duration_min: 30 });
    await useGroupMembers().load(g.id);
    await useGroupMembers().refresh();
    return { g, m: useGroupMembers().rows.value[0] };
  }

  test("deleting the group saves a member's held moves first (check CHK-1)", async () => {
    const { g, m } = await openGroupWithMember();
    useGroupMembers().hold(m.id, { offset_min: 45 });
    expect(await callsOf(() => useGroupTemplates().remove(g.id))).toEqual(["db_batch", "db_batch"]);
    const [saved] = await listLiveMembers(g.id);
    const deleted = (await listAllGroups()).find((x) => x.id === g.id);
    expect(saved.offset_min).toBe(45);
    expect(saved.updated_at <= (deleted?.deleted_at ?? "")).toBe(true); // saved before, not after, the delete
  });

  test("a plan member moved twice and sideways: one batch with the plan and every member (was MF-73)", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "A", start_col: 0, end_col: 0 });
    const b = await createActivity({ start_at: E, end_at: by(E, 60), topic: "B", start_col: 0, end_col: 0 });
    const p = await createPlan("Morning", S, [a.id, b.id]);
    await Promise.all([useActivities().refresh(), usePlans().refresh()]);
    const calls = await callsOf(async () => {
      usePlans().holdShift(p.id, 15 * 60_000, a.id);
      usePlans().holdShift(p.id, 15 * 60_000, a.id);
      useActivities().hold(a.id, { start_col: 1, end_col: 1 });
      await endSession();
    });
    expect(calls).toEqual(["db_batch"]);
    expect(names()).toHaveLength(1);
    const rows = await listActivities();
    expect(rows.map((r) => [r.start_at, r.start_col])).toEqual([[by(S, 30), 1], [by(E, 30), 0]]);
    expect((await listLivePlans())[0].origin_at).toBe(by(S, 30));
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect((await listLivePlans())[0].origin_at).toBe(S);
    await homeMatchesDb();
  });

  test("a failed plan save puts the plan and its members back; a zero shift holds nothing", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "A", start_col: 0, end_col: 0 });
    const p = await createPlan("Morning", S, [a.id]);
    await Promise.all([useActivities().refresh(), usePlans().refresh()]);
    usePlans().holdShift(p.id, 0, a.id);
    expect(sessionPending()).toBe(false);
    usePlans().holdShift(p.id, 20 * 60_000, a.id);
    failNextBatchAt(0);
    expect(await endSession()).toBe(false);
    expect(usePlans().plans.value[0].origin_at).toBe(S);
    expect(names()).toEqual([]);
    await homeMatchesDb();
  });

  test("a sandbox junction: its members in one batch and one step (T65, CP-31)", async () => {
    const { g, m } = await openGroupWithMember();
    await insertMember(g.id, { topic: "Rest", colour: "#222222", note: null, category_ids: [], offset_min: 30, duration_min: 30 });
    await useGroupMembers().refresh();
    const rest = useGroupMembers().rows.value.find((r) => r.topic === "Rest")!;
    const calls = await callsOf(async () => {
      useGroupMembers().holdMany([{ id: m.id, patch: { duration_min: 25 } }, { id: rest.id, patch: { offset_min: 25, duration_min: 35 } }], m.id, { verb: "junction", ownerId: m.id, station: "end" });
      useGroupMembers().holdMany([{ id: 999, patch: { offset_min: 1 } }], m.id); // a row it doesn't hold: nothing
      await endSession();
    });
    expect(calls).toEqual(["db_batch"]);
    expect(names(groupHistory(g.id))).toEqual(['Junction "Run" / "Rest" −5 min']);
    expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(g.id));
  });

  test("a sandbox member: one batch, the group stamped, its own history", async () => {
    const { g, m } = await openGroupWithMember();
    const calls = await callsOf(async () => {
      useGroupMembers().hold(m.id, { offset_min: 15 });
      useGroupMembers().hold(m.id, { offset_min: 30, start_col: 1, end_col: 1 });
      await endSession();
    });
    expect(calls).toEqual(["db_batch"]);
    expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(g.id));
    expect(useGroupTemplates().groups.value.find((x) => x.id === g.id)?.updated_at).toBe(useGroupMembers().rows.value[0].updated_at);
    expect(names(groupHistory(g.id))).toHaveLength(1);
    expect(names()).toEqual([]);
    useGroupMembers().hold(m.id, { offset_min: 45 });
    failNextBatchAt(0);
    expect(await endSession()).toBe(false);
    expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(g.id)); // put back
    expect(names(groupHistory(g.id))).toHaveLength(1);
  });
});

describe("a running Doing keeps its bend (V3.4 T74 Q18)", () => {
  /** A Doing started 2 hours ago in column 0; its end is now. */
  async function running() {
    const now = new Date().toISOString();
    const a = await createActivity({ start_at: by(now, -120), end_at: by(now, -60), topic: "R", start_col: 0, end_col: 0 });
    await Promise.all([useActivities().refresh(), usePlans().refresh()]);
    await useActivities().startDoing(a.id, { inPlan: false });
    return a;
  }
  const row = (id: number) => useActivities().activities.value.find((r) => r.id === id)!;

  test("turned by a canvas move: the middle of its start → now stored, in the step, so undo clears it and redo writes it", async () => {
    const a = await running();
    useActivities().hold(a.id, { end_col: 2 }); // its end moved column
    expect(row(a.id).turn_min).toBe(60);
    await endSession();
    expect(names()).toEqual(['Column for "R"']); // T74 Q7
    expect((await listActivities())[0]).toMatchObject({ end_at: "open", end_col: 2, turn_min: 60 });
    await H.undo(HOME_HISTORY);
    expect((await listActivities())[0]).toMatchObject({ end_col: 0, turn_min: null });
    await H.redo(HOME_HISTORY);
    expect((await listActivities())[0]).toMatchObject({ end_col: 2, turn_min: 60 });
    await homeMatchesDb();
  });

  test("a stored bend stays; back in one column, none; a Line not running, none", async () => {
    const a = await running();
    useActivities().hold(a.id, { end_col: 2, turn_min: 20 });
    expect(row(a.id).turn_min).toBe(20);
    useActivities().hold(a.id, { end_col: 0, turn_min: null }); // straight again, as a drop back writes it
    expect(row(a.id).turn_min).toBeNull();
    const b = await createActivity({ start_at: S, end_at: E, topic: "B", start_col: 3, end_col: 3 });
    await endSession();
    await useActivities().refresh();
    useActivities().hold(b.id, { end_col: 5 });
    expect(row(b.id).turn_min).toBeNull(); // its end doesn't move with the clock: the middle stays the middle
    await endSession();
    await homeMatchesDb();
  });
});

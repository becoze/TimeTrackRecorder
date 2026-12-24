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

  test("the last move wins when one update touches a row twice, then a later drag continues it", async () => {
    const { id } = await seed();
    const store = useActivities();
    store.holdMany([
      { id, patch: { start_col: 1, end_col: 1 } },
      { id: 999, patch: { end_col: 4 } },
      { id, patch: { start_col: 2, end_col: 2 } },
    ], id);
    store.hold(id, { start_col: 3, end_col: 3 });
    expect(await callsOf(endSession)).toEqual(["db_batch"]);
    expect(names()).toHaveLength(1);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect(store.activities.value[0].start_col).toBe(0);
    await homeMatchesDb();
    await H.redo(HOME_HISTORY);
    expect(store.activities.value[0].start_col).toBe(3);
    await homeMatchesDb();
  });

  test("moving a just-drawn untitled Line keeps it when selection leaves", async () => {
    const store = useActivities();
    await Promise.all([store.refresh(), usePlans().refresh()]);
    const row = await store.create({ start_at: S, end_at: E, topic: "untitled" });
    store.hold(row.id, { start_col: 1, end_col: 1 });
    await store.dismiss();
    await endSession();
    expect(await listActivities()).toMatchObject([{ id: row.id, start_col: 1, end_col: 1 }]);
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

  test.each(["save", "undo", "jump"])("a failed move during %s leaves the earlier rename available for a later Undo", async (action) => {
    const a = await seed("Original");
    await useActivities().update(a.id, { topic: "Saved" });
    nudge(a.id, 10);
    failNextBatchAt(0);
    if (action === "save") expect(await endSession()).toBe(false);
    else if (action === "undo") await H.undo(HOME_HISTORY);
    else await H.moveTo(HOME_HISTORY, 0);
    expect(H.applying.value).toBe(false);
    expect(H.historyOf(HOME_HISTORY).cursor).toBe(1);
    expect(names()).toEqual(['Rename to "Saved" for "Original"']);
    expect(await listActivities()).toMatchObject([{ topic: "Saved", start_at: S, end_at: E }]);
    await homeMatchesDb();

    await H.undo(HOME_HISTORY);
    expect(await listActivities()).toMatchObject([{ topic: "Original", start_at: S, end_at: E }]);
    await homeMatchesDb();
  });

  test("one move with two changes rolls back to the saved column, skipping the intermediate column", async () => {
    const { id } = await seed();
    useActivities().holdMany([1, 2].map((col) => ({ id, patch: { start_col: col, end_col: col } })), id);
    failNextBatchAt(0);
    expect(await endSession()).toBe(false);
    expect(names()).toEqual([]);
    await homeMatchesDb();
  });

  test.each(["open", "queued"])("a failed save followed by a newer %s move undoes to the saved position", async (mode) => {
    const { id } = await seed();
    nudge(id, 5);
    failNextBatchAt(0);
    const first = endSession();
    nudge(id, 10);
    const queued = mode === "queued" ? endSession() : null;
    expect(await first).toBe(false);
    if (queued) await queued;
    else expect(await endSession()).toBe(true);
    expect((await listActivities())[0].start_at).toBe(by(S, 15));
    expect(names()).toEqual(['Move +15 min for "R"']);
    await H.undo(HOME_HISTORY);
    expect((await listActivities())[0].start_at).toBe(S);
    await homeMatchesDb();
    await H.redo(HOME_HISTORY);
    expect((await listActivities())[0].start_at).toBe(by(S, 15));
    await homeMatchesDb();
  });

  test("a resize after a failed move keeps the newer valid Line with its start before its end", async () => {
    const { id } = await seed();
    nudge(id, -120);
    failNextBatchAt(0);
    const first = endSession();
    useActivities().hold(id, { end_at: by(E, -135) });
    expect(await first).toBe(false);
    expect(await endSession()).toBe(true);
    expect(await listActivities()).toMatchObject([{ start_at: by(S, -120), end_at: by(E, -135) }]);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect(await listActivities()).toMatchObject([{ start_at: S, end_at: E }]);
    await homeMatchesDb();
  });

  test("a drag begun while Undo waits never leaves storage ahead of the screen", async () => {
    const { id } = await seed();
    nudge(id, 5);
    const undo = H.undo(HOME_HISTORY);
    nudge(id, 10);
    await undo;
    await endSession();
    expect((await listActivities())[0].start_at).toBe(by(S, 15));
    await homeMatchesDb();
  });

  test("a third drag may deliberately return to the first failed minute", async () => {
    const { id } = await seed();
    nudge(id, 5);
    failNextBatchAt(0);
    const first = endSession();
    nudge(id, 10);
    const second = endSession();
    nudge(id, -10);
    expect(await first).toBe(false);
    await second;
    expect(await endSession()).toBe(true);
    expect((await listActivities())[0].start_at).toBe(by(S, 5));
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect((await listActivities())[0].start_at).toBe(by(S, 15));
    await H.undo(HOME_HISTORY);
    expect((await listActivities())[0].start_at).toBe(S);
    await homeMatchesDb();
  });

  test("a second drag of a different field keeps its change and discards inherited time", async () => {
    const { id } = await seed();
    nudge(id, 5);
    failNextBatchAt(0);
    const first = endSession();
    useActivities().hold(id, { start_col: 3, end_col: 3 });
    expect(await first).toBe(false);
    expect(await endSession()).toBe(true);
    expect(await listActivities()).toMatchObject([{ start_at: S, end_at: E, start_col: 3, end_col: 3 }]);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect(await listActivities()).toMatchObject([{ start_at: S, end_at: E, start_col: 0, end_col: 0 }]);
    await homeMatchesDb();
  });

  test("failure restores inherited fields without discarding the latest drag", async () => {
    const { id } = await seed();
    const store = useActivities();
    store.hold(id, { start_col: 1, end_col: 1 });
    failNextBatchAt(0);
    const first = endSession();
    store.hold(id, { end_col: 3 });
    expect(await first).toBe(false);
    expect(store.activities.value[0]).toMatchObject({ start_col: 0, end_col: 3 });
    failNextBatchAt(0);
    expect(await endSession()).toBe(false);
    expect(names()).toEqual([]);
    await homeMatchesDb();
  });

  test("an overlapping move back to the last saved minute leaves no extra step", async () => {
    const { id } = await seed();
    nudge(id, 5);
    failNextBatchAt(0);
    const first = endSession();
    nudge(id, -5);
    expect(await first).toBe(false);
    expect(await callsOf(endSession)).toEqual([]);
    expect(names()).toEqual([]);
    await homeMatchesDb();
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

  test("a failed plan shift leaves a different activity's newer move alone", async () => {
    const member = await seed();
    const plan = await createPlan("Morning", S, [member.id]);
    const other = await seed("Independent");
    usePlans().holdShift(plan.id, 10 * 60_000, member.id);
    failNextBatchAt(0);
    const first = endSession();
    nudge(other.id, 5);
    expect(await first).toBe(false);
    expect(await endSession()).toBe(true);
    expect(names()).toEqual(['Move +5 min for "Independent"']);
    expect((await listLivePlans())[0].origin_at).toBe(S);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect((await listActivities()).map((a) => a.start_at)).toEqual([S, S]);
    await homeMatchesDb();
  });

  test("a failed first shift never becomes the origin restored by Undo", async () => {
    const a = await seed();
    const plan = await createPlan("Morning", S, [a.id]);
    await usePlans().refresh();
    usePlans().holdShift(plan.id, 10 * 60_000, a.id);
    failNextBatchAt(0);
    const first = endSession();
    usePlans().holdShift(plan.id, 5 * 60_000, a.id);
    expect(await first).toBe(false);
    expect(await endSession()).toBe(true);
    expect((await listLivePlans())[0].origin_at).toBe(by(S, 15));
    await H.undo(HOME_HISTORY);
    expect((await listLivePlans())[0].origin_at).toBe(S);
    expect((await listActivities())[0].start_at).toBe(S);
    await homeMatchesDb();
  });

  test("an overlapping plan shift that cancels itself cannot bring the failed shift back", async () => {
    const a = await seed();
    const p = await createPlan("Morning", S, [a.id]);
    await usePlans().refresh();
    const shift = (minutes: number) => usePlans().holdShift(p.id, minutes * 60_000, a.id);
    shift(10);
    failNextBatchAt(0);
    const first = endSession();
    shift(5);
    shift(-5);
    expect(await first).toBe(false);
    expect(await callsOf(endSession)).toEqual([]);
    expect(names()).toEqual([]);
    expect((await listLivePlans())[0].origin_at).toBe(S);
    await homeMatchesDb();
  });

  test.each(["open", "queued"])("a newer %s resize stays inside Day 7 after a failed Group move", async (mode) => {
    const { g, m } = await openGroupWithMember();
    const store = useGroupMembers();
    await store.update(m.id, { offset_min: 10050 });
    clearAllHistories();
    store.hold(m.id, { offset_min: 10000 });
    failNextBatchAt(0);
    const first = endSession();
    store.hold(m.id, { duration_min: 60 });
    const queued = mode === "queued" ? endSession() : null;
    expect(await first).toBe(false);
    if (queued) await queued;
    else expect(await endSession()).toBe(true);
    expect(await listLiveMembers(g.id)).toMatchObject([{ offset_min: 10000, duration_min: 60 }]);
    expect(store.rows.value).toEqual(await listLiveMembers(g.id));
    await H.undo(groupHistory(g.id));
    expect(await listLiveMembers(g.id)).toMatchObject([{ offset_min: 10050, duration_min: 30 }]);
    expect(store.rows.value).toEqual(await listLiveMembers(g.id));
  });

  test("two failed Group saves return the member to its original offset", async () => {
    const { g, m } = await openGroupWithMember();
    const store = useGroupMembers();
    store.hold(m.id, { offset_min: 10 });
    failNextBatchAt(0);
    const first = endSession();
    store.hold(m.id, { offset_min: 15 });
    expect(await first).toBe(false);
    failNextBatchAt(0);
    expect(await endSession()).toBe(false);
    expect(names(groupHistory(g.id))).toEqual([]);
    expect(store.rows.value).toEqual(await listLiveMembers(g.id));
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

  test("a Group member moved away and back in one update has no saved change or Undo step", async () => {
    const { g, m } = await openGroupWithMember();
    const store = useGroupMembers();
    store.holdMany([
      { id: m.id, patch: { offset_min: 15 } },
      { id: m.id, patch: { offset_min: m.offset_min } },
    ], m.id);
    expect(await callsOf(endSession)).toEqual([]);
    expect(names(groupHistory(g.id))).toEqual([]);
    expect(store.rows.value).toEqual(await listLiveMembers(g.id));
  });

  test("a failed Group write restores the original offset when a member moved twice", async () => {
    const { g, m } = await openGroupWithMember();
    const store = useGroupMembers();
    store.holdMany([15, 30].map((offset_min) => ({ id: m.id, patch: { offset_min } })), m.id);
    failNextBatchAt(0);
    expect(await endSession()).toBe(false);
    expect(names(groupHistory(g.id))).toEqual([]);
    expect(store.rows.value).toEqual(await listLiveMembers(g.id));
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

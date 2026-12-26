// The canvas undo history (V3.4 T63): every recorded action undoes and redoes exactly, in one
// batch, with the stores still equal to the DB. Store and history state are module-level, so each
// test starts from a fresh DB and empty histories.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { callsOf } from "../support/ipcLog";
import { failNextBatchAt } from "../support/tauriCore";
import { holdNextSelect } from "../support/sqlPlugin";
import { createPlan } from "../support/plans";
import { createActivity, listActivities } from "../../src/lib/db/activities";
import { createCategory } from "../../src/lib/db/categories";
import { createGroup, insertMember, listLiveMembers, updateGroupName } from "../../src/lib/db/groups";
import { listLivePlans } from "../../src/lib/db/planInstances";
import {
  HOME_HISTORY,
  asOneStep,
  clearAllHistories,
  closeHistoryBurst,
  groupHistory,
  holdSteps,
  releaseSteps,
} from "../../src/composables/canvasHistory";
import { useActivities } from "../../src/composables/useActivities";
import { useCanvasHistory } from "../../src/composables/useCanvasHistory";
import { useCategories } from "../../src/composables/useCategories";
import { useGroupMembers } from "../../src/composables/useGroupMembers";
import { useGroupTemplates } from "../../src/composables/useGroupTemplates";
import { usePlans } from "../../src/composables/usePlans";
import { nameText } from "../../src/lib/history/stepName";

const S = "2026-01-01T09:00:00.000Z";
const E = "2026-01-01T10:00:00.000Z";
const H = useCanvasHistory();

/** What the user sees of an activity: every field a step can change. */
const shown = (rows: { topic: string; start_at: string; end_at: string; colour: string | null; note: string | null; start_col: number | null; end_col: number | null; category_ids: number[] }[]) =>
  rows.map((r) => [r.topic, r.start_at, r.end_at, r.colour, r.note, r.start_col, r.end_col, r.category_ids]);

async function homeMatchesDb() {
  expect(useActivities().activities.value).toEqual(await listActivities());
  expect(usePlans().plans.value).toEqual(await listLivePlans());
}

async function syncHome() {
  await Promise.all([useActivities().refresh(), usePlans().refresh(), useCategories().refresh()]);
}

const names = (key = HOME_HISTORY) => H.historyOf(key).entries.map((e) => nameText(e.value.name));

/** Undo then redo `key`'s newest step: the user's view goes back to `before`, then forward again. */
async function roundTrip(read: () => Promise<unknown>, key = HOME_HISTORY) {
  const after = await read();
  expect(await callsOf(() => H.undo(key))).toEqual(["db_batch"]);
  const undone = await read();
  await H.redo(key);
  expect(await read()).toEqual(after);
  return undone;
}

beforeEach(async () => {
  await freshDb();
  clearAllHistories();
  await useActivities().select(null);
  await syncHome();
});

describe("Home: each recorded action undoes and redoes exactly", () => {
  test("draw: undo tombstones, redo brings back the same row", async () => {
    const before = shown(await listActivities());
    const row = await useActivities().create({ start_at: S, end_at: E, start_col: 0 });
    await useActivities().update(row.id, { topic: "Kept" }); // keeps it past the silent discard
    await H.undo(HOME_HISTORY);
    await H.undo(HOME_HISTORY);
    expect(shown(await listActivities())).toEqual(before);
    await homeMatchesDb();
    await H.redo(HOME_HISTORY);
    expect((await listActivities()).map((a) => a.id)).toEqual([row.id]);
    await homeMatchesDb();
  });

  test("move, column, topic, colour, note and tags each round-trip", async () => {
    const tag = await createCategory({ name: "Work" });
    await useCategories().refresh();
    const a = await createActivity({ start_at: S, end_at: E, topic: "Reading", start_col: 0, end_col: 0 });
    await syncHome();
    const read = async () => shown(await listActivities());
    const start = await read();
    const edits = [
      { start_at: "2026-01-01T09:15:00.000Z", end_at: "2026-01-01T10:15:00.000Z" },
      { start_col: 2, end_col: 2 },
      { topic: "Deep" },
      { colour: "#000000" },
      { note: "n" },
      { category_ids: [tag.id] },
    ];
    for (const patch of edits) {
      const prev = await read();
      await useActivities().update(a.id, patch);
      expect(await roundTrip(read)).toEqual(prev);
      await homeMatchesDb();
    }
    expect(names()).toEqual([
      'Move +15 min for "Reading"',
      'Column for "Reading"',
      'Rename to "Deep" for "Reading"',
      'Colour for "Deep"',
      'Note for "Deep"',
      '+ tag Work for "Deep"',
    ]);
    await H.moveTo(HOME_HISTORY, 0); // a jump to Start: one batch back through all six
    expect(await read()).toEqual(start);
    await homeMatchesDb();
  });

  test("a burst of topic saves is one step until the field closes it (Q5)", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "R" });
    await syncHome();
    for (const t of ["Re", "Rea", "Read"]) await useActivities().update(a.id, { topic: t }, { mergeKey: `topic:${a.id}` });
    closeHistoryBurst(HOME_HISTORY);
    await useActivities().update(a.id, { topic: "Reading" }, { mergeKey: `topic:${a.id}` });
    expect(names()).toEqual(['Rename to "Read" for "R"', 'Rename to "Reading" for "Read"']);
  });

  test("delete: undo restores the row with its tags", async () => {
    const tag = await createCategory({ name: "Work" });
    const a = await createActivity({ start_at: S, end_at: E, topic: "Gone" });
    await useActivities().update(a.id, { category_ids: [tag.id] });
    await syncHome();
    const before = shown(await listActivities());
    await useActivities().remove(a.id);
    await H.undo(HOME_HISTORY);
    expect(shown(await listActivities())).toEqual(before);
    await homeMatchesDb();
  });

  test("Doing is not a step, and a redo over it is skipped (Q1, Q2, Q19)", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "R" });
    await syncHome();
    await useActivities().update(a.id, { end_at: "2026-01-01T10:30:00.000Z" });
    await H.undo(HOME_HISTORY);
    await useActivities().startDoing(a.id, { inPlan: false });
    expect(H.historyOf(HOME_HISTORY).entries).toHaveLength(1);
    const doing = shown(await listActivities());
    await H.redo(HOME_HISTORY);
    expect(shown(await listActivities())).toEqual(doing);
    expect(H.skipped.get(H.historyOf(HOME_HISTORY).entries[0].id)).toBe(1);
    expect(H.unseen.has(HOME_HISTORY)).toBe(true);
  });

  test("the silent discard of an empty new activity forgets its draw (Q3)", async () => {
    const row = await useActivities().create({ start_at: S, end_at: E });
    expect(names()).toEqual(['New for "untitled"']);
    await useActivities().select(null);
    expect(names()).toEqual([]);
    expect(row.id).toBeGreaterThan(0);
  });

  test("moves recorded while history is busy stay together when released", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "A", start_col: 0, end_col: 0 });
    await syncHome();
    holdSteps(HOME_HISTORY);
    try {
      useActivities().hold(a.id, { start_col: 1, end_col: 1 });
      useActivities().hold(a.id, { start_col: 2, end_col: 2 });
      expect(names()).toEqual([]);
    } finally {
      releaseSteps(HOME_HISTORY);
    }
    expect(names()).toHaveLength(1);
    await H.undo(HOME_HISTORY);
    expect((await listActivities())[0].start_col).toBe(0);
    await homeMatchesDb();
  });

  test("two writes inside asOneStep are one step (a plan member dropped sideways, MF-73)", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "R" });
    await syncHome();
    await asOneStep(HOME_HISTORY, null, async () => {
      await useActivities().update(a.id, { start_at: "2026-01-01T09:05:00.000Z", end_at: "2026-01-01T10:05:00.000Z" });
      await useActivities().update(a.id, { start_col: 1, end_col: 1 });
    });
    expect(names()).toEqual(['Move +5 min for "R"']);
  });
});

describe("Home: plans come back whole (Q4)", () => {
  async function seedPlan() {
    const a = await createActivity({ start_at: S, end_at: E, topic: "A" });
    const b = await createActivity({ start_at: E, end_at: "2026-01-01T11:00:00.000Z", topic: "B" });
    const p = await createPlan("Morning", S, [a.id, b.id]);
    await syncHome();
    return { a, b, p };
  }
  const read = async () => [shown(await listActivities()), (await listLivePlans()).map((p) => [p.name, p.origin_at, p.member_ids])];

  test("plan shift", async () => {
    const { p } = await seedPlan();
    const prev = await read();
    await usePlans().shift(p.id, 30 * 60_000);
    expect(await roundTrip(read)).toEqual(prev);
    expect(names()).toEqual(["Plan Morning +30 min"]);
    await homeMatchesDb();
  });

  test("ungroup", async () => {
    const { p } = await seedPlan();
    const prev = await read();
    await usePlans().ungroup(p.id);
    expect(await roundTrip(read)).toEqual(prev);
    await homeMatchesDb();
  });

  test("delete one member, and delete the whole plan", async () => {
    const { a, p } = await seedPlan();
    const prev = await read();
    await usePlans().deleteOne(a.id);
    expect(await roundTrip(read)).toEqual(prev);
    await H.undo(HOME_HISTORY);
    await usePlans().deleteAll(p.id);
    expect(await roundTrip(read)).toEqual(prev);
    expect(names()).toEqual(["Delete plan Morning (2)"]);
    await homeMatchesDb();
  });

  test("using a Group twice keeps its work, break and work bars through Undo and Redo", async () => {
    const groups = useGroupTemplates();
    await groups.refresh();
    const g = await groups.create();
    const work = { topic: "Work", colour: "#336699", note: null, category_ids: [], duration_min: 25 };
    await insertMember(g.id, { ...work, offset_min: 30 });
    await insertMember(g.id, { ...work, offset_min: 0 });
    await insertMember(g.id, { ...work, topic: "Break", colour: "#008800", offset_min: 25, duration_min: 5 });
    const [preview] = await groups.insertable();
    expect(preview.swatches).toEqual([
      { colour: work.colour, duration: 25 },
      { colour: "#008800", duration: 5 },
      { colour: work.colour, duration: 25 },
    ]);
    await usePlans().insertGroup(g.id);
    const once = await read();
    await usePlans().insertGroup(g.id);
    expect(await roundTrip(read)).toEqual(once);
    await homeMatchesDb();
    expect(await groups.insertable()).toEqual([preview]);
  });

  test("insert plan", async () => {
    const g = await createGroup();
    await updateGroupName(g.id, "Morning");
    await insertMember(g.id, { topic: "Run", colour: "#111111", note: null, category_ids: [], offset_min: 0, duration_min: 30 });
    const prev = await read();
    await usePlans().insertGroup(g.id);
    expect(await roundTrip(read)).toEqual(prev);
    expect(names()).toEqual(["Insert plan Morning"]);
    await homeMatchesDb();
  });
});

describe("sandbox: its own history of 25 (Q7, Q7a)", () => {
  async function openGroup() {
    await useGroupTemplates().refresh();
    const group = await useGroupTemplates().create();
    await useGroupMembers().load(group.id);
    return group;
  }
  const membersMatchDb = async (id: number) => expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(id));

  test("draw, move, edit, Pomodoro and delete round-trip; Home's history is untouched", async () => {
    const g = await openGroup();
    const key = groupHistory(g.id);
    const read = async () => (await listLiveMembers(g.id)).map((m) => [m.topic, m.offset_min, m.duration_min, m.start_col]);
    let prev = await read();
    const m = await useGroupMembers().create({ offset_min: 0, duration_min: 30, start_col: 0 });
    expect(await roundTrip(read, key)).toEqual(prev);
    for (const patch of [{ offset_min: 15 }, { topic: "Run" }]) {
      prev = await read();
      await useGroupMembers().update(m.id, patch);
      expect(await roundTrip(read, key)).toEqual(prev);
    }
    prev = await read();
    const blank = { topic: "Focus", colour: "#123456", note: null, category_ids: [], offset_min: 60, duration_min: 25 };
    await asOneStep(key, { verb: "pomodoro" }, () => useGroupMembers().addPomodoro([blank, { ...blank, offset_min: 90 }]));
    expect(await roundTrip(read, key)).toEqual(prev);
    prev = await read();
    await useGroupMembers().remove(m.id);
    expect(await roundTrip(read, key)).toEqual(prev);
    await membersMatchDb(g.id);
    expect(names(key)).toEqual(['New for "untitled"', 'Move +15 min for "untitled"', 'Rename to "Run" for "untitled"', "Add Pomodoro (2)", 'Delete "Run"']);
    expect(names()).toEqual([]);
  });

  test("keeps 25 steps; deleting the group drops its history", async () => {
    const g = await openGroup();
    const m = await useGroupMembers().create({ offset_min: 0, duration_min: 30 });
    for (let i = 1; i <= 30; i++) await useGroupMembers().update(m.id, { offset_min: i });
    expect(H.historyOf(groupHistory(g.id)).entries).toHaveLength(25);
    await useGroupTemplates().remove(g.id);
    expect(H.historyOf(groupHistory(g.id)).entries).toHaveLength(0);
  });
});

describe("buttons, panel and failures", () => {
  test("the summary names the steps; the panel clears the Red dot (Q11, Q19)", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "R" });
    await syncHome();
    expect(H.summary(HOME_HISTORY)).toEqual({ canUndo: false, canRedo: false, undoName: null, redoName: null });
    await useActivities().update(a.id, { colour: "#000000" });
    expect(H.summary(HOME_HISTORY)).toMatchObject({ canUndo: true, undoName: 'Colour for "R"' });
    await H.undo(HOME_HISTORY);
    expect(H.summary(HOME_HISTORY)).toMatchObject({ canUndo: false, canRedo: true, redoName: 'Colour for "R"' });
    H.unseen.add(HOME_HISTORY);
    H.setPanelOpen(HOME_HISTORY, true);
    expect([H.panelOpen.has(HOME_HISTORY), H.unseen.has(HOME_HISTORY)]).toEqual([true, false]);
    H.setPanelOpen(HOME_HISTORY, false);
    expect(H.panelOpen.has(HOME_HISTORY)).toBe(false);
  });

  test("a failed write changes nothing and shows in the panel; listeners hear each apply", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "R" });
    await syncHome();
    await useActivities().update(a.id, { topic: "X" });
    const heard: number[][] = [];
    const stop = H.onApplied((_key, ids) => heard.push(ids.activity));
    failNextBatchAt(0);
    await H.undo(HOME_HISTORY);
    expect([H.errors.has(HOME_HISTORY), H.historyOf(HOME_HISTORY).cursor, heard]).toEqual([true, 1, []]);
    await homeMatchesDb();
    await H.undo(HOME_HISTORY);
    expect([H.errors.has(HOME_HISTORY), heard]).toEqual([false, [[a.id]]]);
    stop();
  });

  test("a sandbox that isn't open can't be played; Start can't be undone", async () => {
    await H.undo(HOME_HISTORY);
    expect(await callsOf(() => H.undo(groupHistory(999)))).toEqual([]);
  });

  test("join, Blank and Import hints name their steps", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "A" });
    const b = await createActivity({ start_at: "2026-01-01T10:10:00.000Z", end_at: "2026-01-01T11:00:00.000Z", topic: "B" });
    await syncHome();
    await asOneStep(HOME_HISTORY, { verb: "join", partner: a }, () => useActivities().update(b.id, { start_at: E }));
    await asOneStep(HOME_HISTORY, { verb: "blank" }, () => useActivities().update(b.id, { topic: "untitled", colour: "#000000" }));
    await asOneStep(HOME_HISTORY, { verb: "import", name: "Deep" }, () => useActivities().create({ start_at: S, end_at: S }));
    expect(names()).toEqual(['Join "B" to "A"', 'Blank for "untitled"', "Import Deep"]);
  });
});

describe("check CHK-1, CHK-2", () => {
  test("a colour undoes after Doing starts, and the Doing keeps running (CHK-1)", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "R" });
    await syncHome();
    await useActivities().update(a.id, { colour: "#000000" });
    await useActivities().startDoing(a.id, { inPlan: false });
    await H.undo(HOME_HISTORY);
    const [row] = await listActivities();
    expect([row.colour, row.end_at]).toEqual([a.colour, "open"]);
    expect(H.skipped.size).toBe(0);
    await homeMatchesDb();
  });

  test("an undo pressed while a save is in flight undoes that save, after it lands (CHK-2)", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "R" });
    await syncHome();
    await useActivities().update(a.id, { colour: "#000000" });
    const release = holdNextSelect();
    const saving = useActivities().update(a.id, { topic: "Typed" }, { mergeKey: `topic:${a.id}` });
    const undoing = H.undo(HOME_HISTORY);
    release();
    await Promise.all([saving, undoing]);
    const [row] = await listActivities();
    expect([row.topic, row.colour]).toEqual(["R", "#000000"]);
    expect(names()).toEqual(['Colour for "R"', 'Rename to "Typed" for "R"']);
    expect(H.historyOf(HOME_HISTORY).cursor).toBe(1);
    await homeMatchesDb();
  });

  test("a step recorded while an undo writes goes in after it", async () => {
    const a = await createActivity({ start_at: S, end_at: E, topic: "R" });
    await syncHome();
    await useActivities().update(a.id, { colour: "#000000" });
    const undoing = H.undo(HOME_HISTORY);
    await new Promise((r) => setTimeout(r, 0)); // the undo is past its wait, writing
    await useActivities().update(a.id, { note: "n" });
    await undoing;
    expect(names()).toEqual(['Note for "R"']);
    expect(H.historyOf(HOME_HISTORY).cursor).toBe(1);
    await homeMatchesDb();
  });
});

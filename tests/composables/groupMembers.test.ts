// Group-members store (V3.3 T39): member writes splice rows, the groups store mirrors the stamps,
// a category delete keeps every store equal to the DB. Store state is module-level, so each test
// re-syncs the stores with its fresh DB.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freshDb } from "../support/db";
import { callsOf, ipcLog } from "../support/ipcLog";
import * as commands from "../support/tauriCore";
import { failNextSelect, holdNextSelect } from "../support/sqlPlugin";
import { listActivities } from "../../src/lib/db/activities";
import { insertMember, listLiveGroups, listLiveMembers, updateMember } from "../../src/lib/db/groups";
import { listLiveTemplates } from "../../src/lib/db/templates";
import { clearAllHistories, groupHistory, historyOf } from "../../src/composables/canvasHistory";
import { endSession } from "../../src/composables/positionSession";
import { onRowPresence } from "../../src/composables/rowPresence";
import { useActivities } from "../../src/composables/useActivities";
import { useCategories } from "../../src/composables/useCategories";
import { pomodoroSetting } from "../../src/composables/pomodoroSetting";
import { useGroupMembers } from "../../src/composables/useGroupMembers";
import { useGroupTemplates } from "../../src/composables/useGroupTemplates";
import { useTemplates } from "../../src/composables/useTemplates";
import { useCanvasHistory } from "../../src/composables/useCanvasHistory";

const T1 = "2026-03-01T00:00:00.000Z";
const T2 = "2026-03-02T00:00:00.000Z";

const blank = (offset: number, topic = "Run") => ({
  topic,
  colour: "#123456",
  note: null,
  category_ids: [] as number[],
  offset_min: offset,
  duration_min: 30,
});

/** A fresh group open in the store, every store synced. */
async function openGroup() {
  await Promise.all([
    useActivities().refresh(),
    useTemplates().refresh(),
    useCategories().refresh(),
    useGroupTemplates().refresh(),
  ]);
  const group = await useGroupTemplates().create();
  const members = useGroupMembers();
  // A fresh database can reuse the previous test's group ID.
  if (members.groupId.value === group.id) await members.refresh();
  else await members.load(group.id);
  return group;
}

/** The members and groups stores hold exactly what the DB holds. */
async function expectMatchesDb(groupId: number) {
  expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(groupId));
  expect(useGroupTemplates().groups.value).toEqual(await listLiveGroups());
}

beforeEach(freshDb);
beforeEach(clearAllHistories);
afterEach(() => {
  vi.useRealTimers();
});

test("preview, duplicate and save a member without changing the source Group", async () => {
  const original = await openGroup();
  const groups = useGroupTemplates();
  const members = useGroupMembers();
  const rows = [blank(15), blank(15, "Parallel")];
  const preview = members.preview(rows);
  expect(preview.map(m => m.start_col)).toEqual([0, 1]);
  expect(await groups.allMembers()).toEqual([]);
  const saved = await members.addPomodoro(rows);
  expect(saved.map(m => m.start_col)).toEqual([0, 1]);
  const copy = await groups.copy("Copy", saved);
  await groups.rename(copy.id, "Second");
  expect(groups.groups.value.map(g => g.name)).toEqual(["untitled", "Second"]);
  expect((await groups.sizes(await groups.allMembers()))[copy.id]).toBe("2 members · 0h 45m");
  expect((await listLiveMembers(original.id))[0].uuid).not.toBe((await listLiveMembers(copy.id))[0].uuid);
  const templates = useTemplates();
  const tpl = await members.saveAsTemplate(saved[0].id);
  expect(tpl.duration_min).toBe(30);
  await templates.remove(tpl.id);
  const dot = await members.insert({ ...blank(45), duration_min: 0 });
  expect((await members.saveAsTemplate(dot.id)).duration_min).toBeNull();
  await expect(members.saveAsTemplate(99999)).rejects.toThrow("not found");
  expect(templates.templates.value).toHaveLength(1);
  await pomodoroSetting.set('{"cycles":3}');
  await pomodoroSetting.load();
  expect(pomodoroSetting.value.value).toBe('{"cycles":3}');
});

describe("opening a group (QA-N18)", () => {
  test.each([
    { action: "undo deletion", expected: ["Only in A"] },
    { action: "undo edit", expected: ["Only in A"] },
    { action: "draw", expected: ["Only in A", "untitled"] },
    { action: "insert", expected: ["Only in A", "New"] },
    { action: "pomodoro", expected: ["Only in A", "Focus", "Break"] },
    { action: "edit", expected: ["Edited"] },
    { action: "remove", expected: [] },
    { action: "position save", expected: ["Only in A"] },
  ])(
    "a late $action belongs to A after switching to B",
    async ({ action, expected }) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(T1));
      const a = await openGroup();
      const b = await useGroupTemplates().create();
      const m = useGroupMembers();
      const history = useCanvasHistory();
      const key = groupHistory(a.id);
      await m.insert(blank(0, "Keep A"));
      const item = await m.insert(blank(60, "Only in A"));
      if (action === "undo deletion") await m.remove(item.id);
      if (action === "undo edit") await m.update(item.id, { topic: "Edited" });
      await m.load(b.id);
      const onlyB = await m.insert(blank(0, "Only in B"));
      const historyB = historyOf(groupHistory(b.id));
      await m.load(a.id);
      const shown = () => m.rows.value.map((row) => [row.topic, row.offset_min]);
      const before = shown();
      const cursor = historyOf(key).cursor;
      const revision = history.revision.value;
      const undo = action.startsWith("undo");

      // The transaction commits in A, then B opens before the write returns to the store.
      vi.setSystemTime(new Date(T2));
      const invoke = commands.invoke;
      const delayed = vi.spyOn(commands, "invoke").mockImplementationOnce(async <T>(cmd: string, args?: Record<string, unknown>) => {
        const result = await invoke<T>(cmd, args);
        await m.load(b.id);
        return result;
      });
      const tellB = vi.fn();
      const stop = onRowPresence(groupHistory(b.id), tellB);
      try {
        if (undo) await history.undo(key);
        else if (action === "draw") await m.create({ offset_min: 90, duration_min: 30 });
        else if (action === "insert") await m.insert(blank(90, "New"));
        else if (action === "pomodoro") await m.addPomodoro([blank(90, "Focus"), blank(120, "Break")]);
        else if (action === "edit") await m.update(item.id, { topic: "Edited" });
        else if (action === "position save") {
          m.hold(item.id, { offset_min: 90 });
          expect(await endSession()).toBe(true);
        } else await m.remove(item.id);
      } finally {
        delayed.mockRestore();
        stop();
      }
      expect(m.groupId.value).toBe(b.id);
      expect(m.rows.value).toEqual([onlyB]);
      expect(tellB).not.toHaveBeenCalled();
      expect(history.revision.value).toBe(revision);
      expect(historyOf(groupHistory(b.id))).toBe(historyB);
      expect(historyOf(key).cursor).toBe(cursor + (undo ? -1 : 1));
      expect(useGroupTemplates().groups.value.map((g) => g.updated_at)).toEqual([T2, T1]);
      await expectMatchesDb(b.id);

      await m.load(a.id);
      await expectMatchesDb(a.id);
      expect(m.rows.value.map((row) => row.topic)).toEqual(["Keep A", ...expected]);
      if (action === "position save") expect(m.rows.value[1].offset_min).toBe(90);
      if (undo) await history.redo(key);
      else await history.undo(key);
      expect(shown()).toEqual(before);
      await expectMatchesDb(a.id);
    },
  );

  test("an insert still targets the original group when a switch starts before the first write", async () => {
    const a = await openGroup();
    const b = await useGroupTemplates().create();
    const m = useGroupMembers();
    await m.insert(blank(0, "A"));
    const writing = m.insert(blank(0, "Also A"));
    await m.load(b.id);
    expect(await writing).toMatchObject({ group_id: a.id, start_col: 1 });
    await expectMatchesDb(b.id);
    await m.load(a.id);
    expect(m.rows.value.map((row) => row.topic)).toEqual(["A", "Also A"]);
  });

  test.each(["load", "refresh"])("after a late %s the open group still shows its own members and receives new draws", async (read) => {
    const a = await openGroup();
    const m = useGroupMembers();
    const onlyA = await m.insert(blank(0, "Only in A"));
    const b = await useGroupTemplates().create();
    await m.load(b.id);
    const onlyB = await m.insert(blank(0, "Only in B"));

    if (read === "refresh") await m.load(a.id);
    const release = holdNextSelect();
    const slowA = read === "refresh" ? m.refresh() : m.load(a.id);
    await m.load(b.id).finally(release);
    await slowA;

    expect(m.groupId.value).toBe(b.id);
    expect(m.rows.value).toEqual([onlyB]);
    const drawn = await m.create({ offset_min: 30, duration_min: 15 });
    expect(await listLiveMembers(b.id)).toEqual([onlyB, drawn]);
    expect(await listLiveMembers(a.id)).toEqual([onlyA]);
    await expectMatchesDb(b.id);
  });

  test("a failed refresh keeps the open group's last rows and a retry reads the new data", async () => {
    const group = await openGroup();
    const m = useGroupMembers();
    const original = await m.insert(blank(0, "Original"));
    const changed = await updateMember(original.id, { topic: "Changed outside the store" });

    failNextSelect("disk busy");
    await expect(m.refresh()).rejects.toThrow("disk busy");
    expect(m.groupId.value).toBe(group.id);
    expect(m.rows.value).toEqual([original]);
    await m.refresh();
    expect(m.rows.value).toEqual([changed]);
  });

  test("leaving after a failed read keeps the group and its members for a retry", async () => {
    const group = await openGroup();
    const m = useGroupMembers();
    const member = await m.insert(blank(0));
    await m.load((await useGroupTemplates().create()).id);
    failNextSelect("disk busy");
    await expect(m.load(group.id)).rejects.toThrow("disk busy");
    expect(m.groupId.value).toBeNull();
    await expect(m.insert(blank(60))).rejects.toThrow("No group open");
    expect(await callsOf(() => m.pruneIfEmpty(group.id))).toEqual([]);
    await m.load(group.id);
    expect(m.groupId.value).toBe(group.id);
    expect(m.rows.value).toEqual([member]);
    await expectMatchesDb(group.id);
  });
});

describe("leaving a group", () => {
  test("an empty Pomodoro creates no member or history step and does not keep the group alive", async () => {
    const group = await openGroup();
    const members = useGroupMembers();
    expect(await members.addPomodoro([])).toEqual([]);
    expect(historyOf(groupHistory(group.id)).entries).toHaveLength(0);
    await expectMatchesDb(group.id);
    expect(await members.pruneIfEmpty(group.id)).toBe(true);
  });

  test.each([true, false])("leaving waits for the first insert before deciding to remove an empty group (saved: %s)", async (saved) => {
    const group = await openGroup();
    const m = useGroupMembers();
    const release = holdNextSelect();
    if (!saved) commands.failNextBatchAt(0);
    ipcLog.length = 0;
    const writing = m.insert(blank(0, "First"));
    const done = saved ? expect(writing).resolves.toMatchObject({ group_id: group.id }) : expect(writing).rejects.toThrow("injected failure");
    await vi.waitFor(() => expect(ipcLog).toEqual(["sql.select"]));
    const leaving = m.pruneIfEmpty(group.id);
    // Let the leave guard run while the insert still needs its sort order.
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await done;
    expect(await leaving).toBe(!saved);
    expect((await listLiveGroups()).map((row) => row.id)).toEqual(saved ? [group.id] : []);
    expect(m.rows.value.map((row) => row.topic)).toEqual(saved ? ["First"] : []);
    await expectMatchesDb(group.id);
  });

  test.each([true, false])("a first insert finishes while SQLite waits to check the empty group (saved: %s)", async (saved) => {
    const group = await openGroup();
    const m = useGroupMembers();
    const release = holdNextSelect();
    ipcLog.length = 0;
    const leaving = m.pruneIfEmpty(group.id);
    await vi.waitFor(() => expect(ipcLog).toEqual(["sql.select"]));
    if (!saved) commands.failNextBatchAt(0);
    const writing = m.insert(blank(0, "First")).finally(release);
    if (saved) expect(await writing).toMatchObject({ group_id: group.id });
    else await expect(writing).rejects.toThrow("injected failure");
    expect(await leaving).toBe(!saved);
    expect((await listLiveGroups()).map((row) => row.id)).toEqual(saved ? [group.id] : []);
    await expectMatchesDb(group.id);
  });

  test("a slow insert in another group does not delay leaving this empty group", async () => {
    const a = await openGroup();
    const b = await useGroupTemplates().create();
    const m = useGroupMembers();
    const release = holdNextSelect();
    ipcLog.length = 0;
    const writing = m.insert(blank(0, "Only in A"));
    await vi.waitFor(() => expect(ipcLog).toEqual(["sql.select"]));
    await m.load(b.id);
    expect(await m.pruneIfEmpty(b.id).finally(release)).toBe(true);
    expect(await writing).toMatchObject({ group_id: a.id });
    expect((await listLiveGroups()).map((row) => row.id)).toEqual([a.id]);
    await expectMatchesDb(b.id);
  });

  test("a separate write reaching SQLite after the empty group was removed cannot save a hidden member", async () => {
    const group = await openGroup();
    const release = holdNextSelect();
    const writing = insertMember(group.id, blank(0, "Too late"));
    const removed = await useGroupMembers().pruneIfEmpty(group.id).finally(release);
    expect(removed).toBe(true);
    await expect(writing).rejects.toThrow("group_template_members.group_id");
    expect(await listLiveMembers(group.id)).toEqual([]);
  });

  test("leaving and reopening while the first read is pending never treats unread members as empty", async () => {
    await openGroup();
    const m = useGroupMembers();
    const group = await useGroupTemplates().create();
    const member = await insertMember(group.id, blank(0));
    const release = holdNextSelect();
    const reading = m.load(group.id);
    const reopened = m.load(group.id).then(() => m.rows.value);
    try {
      expect(await callsOf(() => m.pruneIfEmpty(group.id))).toEqual([]);
    } finally {
      release();
      await reading;
    }
    expect(await reopened).toEqual([member]);
    expect(await listLiveGroups()).toContainEqual(expect.objectContaining({ id: group.id }));
  });

  test("a member saved outside the empty store prevents removal in the database and the Library", async () => {
    const group = await openGroup();
    const m = useGroupMembers();
    const first = await m.insert(blank(0));
    await m.remove(first.id);
    const history = historyOf(groupHistory(group.id));
    const member = await insertMember(group.id, blank(30));
    expect(m.rows.value).toEqual([]);
    expect(await m.pruneIfEmpty(group.id)).toBe(false);
    expect(await listLiveMembers(group.id)).toEqual([member]);
    expect(await listLiveGroups()).toHaveLength(1);
    expect(useGroupTemplates().groups.value).toHaveLength(1);
    expect(historyOf(groupHistory(group.id))).toBe(history);
    await m.load(group.id);
    expect(m.rows.value).toEqual([member]);
  });

  test("the open group is removed when empty, including after deleting its last member", async () => {
    const group = await openGroup();
    const other = await useGroupTemplates().create();
    const m = useGroupMembers();
    expect(await m.pruneIfEmpty(other.id)).toBe(false);
    expect(await m.pruneIfEmpty(group.id)).toBe(true);
    await m.load(other.id);
    const member = await m.insert(blank(0));
    expect(await callsOf(() => m.pruneIfEmpty(other.id))).toEqual([]);
    await m.remove(member.id);
    expect(await m.pruneIfEmpty(other.id)).toBe(true);
    expect(historyOf(groupHistory(other.id)).entries).toHaveLength(0);
    expect(await listLiveGroups()).toEqual([]);
    await expectMatchesDb(other.id);
  });
});

describe("member writes splice rows, no reloads (CQ-5.9, CQ-5.2e)", () => {
  test("a late Dot becoming a Line fits on Day 7 even when moved to the free centre", async () => {
    const group = await openGroup();
    const m = useGroupMembers();
    const dot = await insertMember(group.id, {
      ...blank(10065), duration_min: 0, start_col: 0, end_col: 0, start_slot: 1, end_slot: 1,
    });
    await m.refresh();
    await m.update(dot.id, { duration_min: 30 });
    expect(m.rows.value).toMatchObject([{ offset_min: 10065, duration_min: 15, start_slot: 0, end_slot: 0 }]);
    await expectMatchesDb(group.id);
    await useCanvasHistory().undo(groupHistory(group.id));
    expect(m.rows.value).toMatchObject([{ duration_min: 0, start_slot: 1, end_slot: 1 }]);
    await useCanvasHistory().redo(groupHistory(group.id));
    expect(m.rows.value).toMatchObject([{ duration_min: 15, start_slot: 0, end_slot: 0 }]);
    await expectMatchesDb(group.id);
  });

  test("create, insert, update, remove: store and group stamps equal the DB", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(T1));
    const g = await openGroup();
    const m = useGroupMembers();
    const drawn = await m.create({ offset_min: 0, duration_min: 15 });
    vi.setSystemTime(new Date(T2));
    await m.insert(blank(30));
    expect(await callsOf(() => m.update(drawn.id, { topic: "Warm up" }))).toEqual(["db_batch", "select"]);
    await expectMatchesDb(g.id);
    expect(await callsOf(() => m.remove(drawn.id))).toEqual(["db_batch"]);
    await expectMatchesDb(g.id);
    expect(useGroupTemplates().groups.value[0].updated_at).toBe(T2);
  });

  test("a member drawn across columns is saved turned, each station landed as a station drop (V3.4 T73 Q2)", async () => {
    const g = await openGroup();
    const m = useGroupMembers();
    const drawn = await m.create({ offset_min: 60, duration_min: 60, start_col: 0, end_col: 2, end_slot: 1 });
    expect(drawn).toMatchObject({ start_col: 0, end_col: 2, start_slot: 0, end_slot: 0, turn_min: null });
    const next = await m.create({ offset_min: 60, duration_min: 60, start_col: 4, end_col: 2, end_slot: 1 });
    expect(next).toMatchObject({ start_col: 4, end_col: 2, end_slot: 1 }); // column 2 taken after the bend: its slot nearest
    await expectMatchesDb(g.id);
  });

  test("a pomodoro is one batch at any size, all or nothing; end follows the rows", async () => {
    const g = await openGroup();
    const m = useGroupMembers();
    const rows = [blank(0, "Focus"), blank(30, "Break"), blank(60, "Focus"), blank(90, "Break")];
    let added: unknown[] = [];
    expect(await callsOf(async () => {
      added = await m.addPomodoro(rows);
    })).toEqual(["select", "db_batch", "select"]);
    expect(added).toHaveLength(4);
    expect(m.rows.value.map((r) => r.topic)).toEqual(["Focus", "Break", "Focus", "Break"]);
    expect(m.end.value).toBe(120);
    await expectMatchesDb(g.id);

    commands.failNextBatchAt(3);
    await expect(m.addPomodoro(rows)).rejects.toThrow("injected failure");
    expect(m.rows.value).toHaveLength(4);
    await expectMatchesDb(g.id);
  });

  test("a failed update throws and leaves the store as it was", async () => {
    await openGroup();
    const m = useGroupMembers();
    const row = await m.insert(blank(0));
    const before = m.rows.value;
    commands.failNextBatchAt(0);
    await expect(m.update(row.id, { topic: "New" })).rejects.toThrow("injected failure");
    expect(m.rows.value).toBe(before);
  });

  test("save as template appends to the templates store without a reload (CQ-2.2d)", async () => {
    await openGroup();
    const tag = await useCategories().create({ name: "Work" });
    const m = useGroupMembers();
    const row = await m.insert({ ...blank(0, "  Deep work  "), note: "  ", category_ids: [tag.id] });
    const calls = await callsOf(() => m.saveAsTemplate(row.id));
    expect(calls).toEqual(["select", "db_batch", "select"]); // next sort, insert + tags, the new row
    expect(useTemplates().templates.value).toEqual(await listLiveTemplates());
    expect(useTemplates().templates.value[0]).toMatchObject({ topic: "Deep work", note: null, category_ids: [tag.id] });
  });

  test("load reads when the group changes, not when it is reopened", async () => {
    const g = await openGroup();
    const other = await useGroupTemplates().create();
    const m = useGroupMembers();
    expect(await callsOf(() => m.load(g.id))).toEqual([]);
    expect(await callsOf(() => m.load(other.id))).toEqual(["select"]);
  });
});

describe("category delete stamps member groups and every store follows (QA-N4)", () => {
  test("activities, templates, groups and members equal the DB, stamps included", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(T1));
    const g = await openGroup();
    const untouched = await useGroupTemplates().create();
    const cats = useCategories();
    const gone = await cats.create({ name: "Gone" });
    const keep = await cats.create({ name: "Keep" });
    const m = useGroupMembers();
    const tagged = await m.insert({ ...blank(0), category_ids: [keep.id, gone.id] });
    vi.setSystemTime(new Date(T2));
    await cats.remove(gone.id);
    expect(m.rows.value.find((r) => r.id === tagged.id)).toMatchObject({ category_ids: [keep.id], updated_at: T2 });
    await expectMatchesDb(g.id);
    expect(useActivities().activities.value).toEqual(await listActivities());
    expect(useTemplates().templates.value).toEqual(await listLiveTemplates());
    expect(useGroupTemplates().groups.value.find((x) => x.id === untouched.id)?.updated_at).toBe(T1);
  });
});

describe("Review's insertable groups (CQ-2.2d)", () => {
  test("only groups with members, with their span label", async () => {
    const g = await openGroup();
    await useGroupTemplates().create(); // empty: not offered
    await useGroupMembers().addPomodoro([blank(0), blank(60)]);
    expect(await useGroupTemplates().insertable()).toEqual([{
      id: g.id, name: "untitled", span: "1h 30m",
      swatches: Array(2).fill({ colour: "#123456", duration: 30 }),
    }]);
  });

  test("short plans show minutes and the first three colours in time order", async () => {
    const g = await openGroup();
    const rows = [
      { ...blank(20), duration_min: 15, colour: "#cc0000" },
      { ...blank(0), duration_min: 5, colour: "#336699" },
      { ...blank(35), duration_min: 5, colour: "#777777" },
      { ...blank(5), duration_min: 15, colour: "#008800" },
    ];
    await useGroupMembers().addPomodoro(rows);
    expect(await useGroupTemplates().insertable()).toEqual([{
      id: g.id, name: "untitled", span: "40m",
      swatches: [
        { colour: "#336699", duration: 5 },
        { colour: "#008800", duration: 15 },
        { colour: "#cc0000", duration: 15 },
      ],
    }]);
  });
});

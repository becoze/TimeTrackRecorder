// Group-members store (V3.3 T39): member writes splice rows, the groups store mirrors the stamps,
// a category delete keeps every store equal to the DB. Store state is module-level, so each test
// re-syncs the stores with its fresh DB.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freshDb } from "../support/db";
import { callsOf } from "../support/ipcLog";
import { failNextBatchAt } from "../support/tauriCore";
import { failNextSelect, holdNextSelect } from "../support/sqlPlugin";
import { listActivities } from "../../src/lib/db/activities";
import { listLiveGroups, listLiveMembers } from "../../src/lib/db/groups";
import { listLiveTemplates } from "../../src/lib/db/templates";
import { useActivities } from "../../src/composables/useActivities";
import { useCategories } from "../../src/composables/useCategories";
import { useGroupMembers } from "../../src/composables/useGroupMembers";
import { useGroupTemplates } from "../../src/composables/useGroupTemplates";
import { useTemplates } from "../../src/composables/useTemplates";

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
  await useGroupMembers().load(group.id);
  return group;
}

/** The members and groups stores hold exactly what the DB holds. */
async function expectMatchesDb(groupId: number) {
  expect(useGroupMembers().rows.value).toEqual(await listLiveMembers(groupId));
  expect(useGroupTemplates().groups.value).toEqual(await listLiveGroups());
}

beforeEach(freshDb);
afterEach(() => {
  vi.useRealTimers();
});

describe("opening a group (QA-N18)", () => {
  test("a read that returns after another group opened is dropped; writes go to the open group", async () => {
    const a = await openGroup();
    const m = useGroupMembers();
    const b = await useGroupTemplates().create();
    await m.load(b.id);
    await m.insert(blank(0, "Only in B"));
    const c = await useGroupTemplates().create();

    const release = holdNextSelect();
    const slowA = m.load(a.id);
    await m.load(c.id);
    release();
    await slowA;

    expect(m.groupId.value).toBe(c.id);
    expect(m.rows.value).toEqual([]);
    const drawn = await m.create({ offset_min: 0, duration_min: 15 });
    expect((await listLiveMembers(c.id)).map((r) => r.id)).toEqual([drawn.id]);
    expect(await listLiveMembers(a.id)).toEqual([]);
    await expectMatchesDb(c.id);
  });

  test("a failed read can be retried: the store doesn't stay bound to an unread group", async () => {
    await openGroup();
    const m = useGroupMembers();
    const b = await useGroupTemplates().create();
    failNextSelect("disk busy");
    await expect(m.load(b.id)).rejects.toThrow("disk busy");
    expect(m.groupId.value).toBeNull();
    await m.load(b.id);
    expect(m.groupId.value).toBe(b.id);
    await expectMatchesDb(b.id);
  });
});

describe("member writes splice rows, no reloads (CQ-5.9, CQ-5.2e)", () => {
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

    failNextBatchAt(3);
    await expect(m.addPomodoro(rows)).rejects.toThrow("injected failure");
    expect(m.rows.value).toHaveLength(4);
    await expectMatchesDb(g.id);
  });

  test("a failed update throws and leaves the store as it was", async () => {
    await openGroup();
    const m = useGroupMembers();
    const row = await m.insert(blank(0));
    const before = m.rows.value;
    failNextBatchAt(0);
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

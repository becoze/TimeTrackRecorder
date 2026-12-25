// Writes return rows, patch only what changed, and stay atomic (V3.3 T36).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freshDb } from "../support/db";
import { createPlan, livePlanOf, planActivities } from "../support/plans";
import { failNextBatchAt } from "../support/tauriCore";
import { getDb } from "../../src/lib/db/client";
import { createActivity, listActivities, listAllActivities, softDeleteActivity, updateActivity } from "../../src/lib/db/activities";
import { createCategory, softDeleteCategoryTree, updateCategory } from "../../src/lib/db/categories";
import { createTemplate, softDeleteTemplate, updateTemplate } from "../../src/lib/db/templates";
import {
  copyGroup,
  createGroup,
  getGroupById,
  insertMember,
  listLiveMembers,
  softDeleteGroup,
  softDeleteMember,
  updateGroupName,
  updateMember,
} from "../../src/lib/db/groups";
import {
  deleteWholePlanInstance,
  listAllPlanInstances,
  shiftPlanInstance,
  ungroupAndDeleteMember,
} from "../../src/lib/db/planInstances";
import { usePlans } from "../../src/composables/usePlans";

const S = "2026-01-01T00:00:00.000Z";
const E = "2026-01-01T01:00:00.000Z";

beforeEach(freshDb);
afterEach(() => {
  vi.useRealTimers();
});

describe("patch only what changed (CQ-5.1)", () => {
  test("a field save leaves other columns as the DB has them", async () => {
    const a = await createActivity({ start_at: S, end_at: E, note: "old" });
    // Another writer changes the note after the editor loaded the row.
    await getDb().execute(`UPDATE activity_objects SET note = 'theirs' WHERE id = $1`, [a.id]);
    expect(await updateActivity(a.id, { topic: "Mine" })).toMatchObject({ topic: "Mine", note: "theirs" });
  });

  test("a tags-only or empty patch still stamps updated_at", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(S));
    const tag = await createCategory({ name: "Work" });
    const a = await createActivity({ start_at: S, end_at: E });
    const t = await createTemplate();
    vi.setSystemTime(new Date(E));
    expect(await updateActivity(a.id, { category_ids: [tag.id] })).toMatchObject({ category_ids: [tag.id], updated_at: E });
    expect((await updateTemplate(t.id, {})).updated_at).toBe(E);
  });
});

describe("a write to a missing or deleted row throws (T36 D5)", () => {
  test("every kind", async () => {
    const a = await createActivity({ start_at: S, end_at: E });
    await softDeleteActivity(a.id);
    await expect(updateActivity(a.id, { topic: "late" })).rejects.toThrow(`activity ${a.id} not found`);
    await expect(updateActivity(999, { category_ids: [] })).rejects.toThrow("activity 999 not found");
    const t = await createTemplate();
    await softDeleteTemplate(t.id);
    await expect(updateTemplate(t.id, { topic: "x" })).rejects.toThrow(`template ${t.id} not found`);
    const c = await createCategory({ name: "C" });
    await softDeleteCategoryTree(c.id);
    await expect(updateCategory(c.id, { name: "x" })).rejects.toThrow(`category ${c.id} not found`);
    const g = await createGroup();
    const m = await insertMember(g.id, { topic: "M", colour: "#111111", note: null, category_ids: [], offset_min: 0, duration_min: 5 });
    await softDeleteMember(m.id);
    await expect(updateMember(m.id, { topic: "x" })).rejects.toThrow(`member ${m.id} not found`);
    await softDeleteGroup(g.id);
    await expect(updateGroupName(g.id, "x")).rejects.toThrow(`group ${g.id} not found`);
  });
});

test("a group copy owns its stations and notes and shares its Tags", async () => {
  const tag = await createCategory({ name: "Focus" });
  const group = await createGroup();
  const original = await insertMember(group.id, { topic: "Write", category_ids: [tag.id],
    colour: "#225566", note: "Draft", offset_min: 20, duration_min: 50,
    start_col: 1, end_col: 3, turn_min: 15, start_slot: -1, end_slot: 1 });
  const copy = await copyGroup("Variation", [original]);
  const [member] = await listLiveMembers(copy.id);
  expect(member.uuid).not.toBe(original.uuid);
  expect(member).toMatchObject({ topic: "Write", offset_min: 20, duration_min: 50,
    category_ids: [tag.id], start_col: 1, end_col: 3, turn_min: 15,
    start_slot: -1, end_slot: 1, note: "Draft" });
  await updateMember(member.id, { note: "Revision" });
  expect((await listLiveMembers(group.id))[0].note).toBe("Draft");
});

describe("members (CQ-1.7, CQ-5.6e)", () => {
  test("one insert: trims topic, clamps span, keeps tag pick order, stamps the group", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(S));
    const work = await createCategory({ name: "Work" });
    const home = await createCategory({ name: "Home" });
    const g = await createGroup();
    vi.setSystemTime(new Date(E));
    const m = await insertMember(g.id, { topic: "  ", colour: "#111111", note: "n", category_ids: [home.id, work.id], offset_min: -5, duration_min: -1 });
    expect(m).toMatchObject({ topic: "untitled", offset_min: 0, duration_min: 0, category_ids: [home.id, work.id], sort_order: 1 });
    expect((await getGroupById(g.id))?.updated_at).toBe(E);
  });

  test("a failed update of a deleted member leaves its group's stamp alone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(S));
    const g = await createGroup();
    const m = await insertMember(g.id, { topic: "M", colour: "#111111", note: null, category_ids: [], offset_min: 0, duration_min: 5 });
    vi.setSystemTime(new Date(E));
    await softDeleteMember(m.id); // stamps the group at E
    vi.setSystemTime(new Date("2026-01-02T00:00:00.000Z"));
    await expect(updateMember(m.id, { topic: "x" })).rejects.toThrow("not found");
    expect((await getGroupById(g.id))?.updated_at).toBe(E);
  });

  test("an update with tags is one transaction", async () => {
    const tag = await createCategory({ name: "Work" });
    const g = await createGroup();
    const m = await insertMember(g.id, { topic: "Old", colour: "#111111", note: null, category_ids: [], offset_min: 0, duration_min: 5 });
    failNextBatchAt(2);
    await expect(updateMember(m.id, { topic: "New", category_ids: [tag.id] })).rejects.toThrow("injected failure");
    expect((await listLiveMembers(g.id))[0]).toMatchObject({ topic: "Old", category_ids: [] });
  });
});

describe("plan shift in SQL matches the JS maths (T36 D10)", () => {
  test.each([
    ["2026-10-14T03:00:00.000Z", 15 * 60_000],
    ["2026-10-14T03:00:00Z", -60_000],
    ["2026-03-31T23:59:59.999Z", 1],
    ["2026-10-04T15:30:00.000Z", 3 * 86_400_000 + 123],
    ["2026-10-14T13:00:00.000+10:00", 300_000],
  ])("%s shifted by %i ms", async (start, delta) => {
    const a = await createActivity({ start_at: S, end_at: E });
    const b = await createActivity({ start_at: E, end_at: "open" });
    await getDb().execute(`UPDATE activity_objects SET start_at = $1, end_at = $1 WHERE id = $2`, [start, a.id]);
    const p = await createPlan("Plan", start, [a.id, b.id]);
    await shiftPlanInstance(p.id, delta);
    const js = new Date(Date.parse(start) + delta).toISOString();
    expect((await planActivities(p.id)).map((r) => [r.start_at, r.end_at])).toEqual([
      [js, js],
      [new Date(Date.parse(E) + delta).toISOString(), "open"],
    ]);
    expect((await livePlanOf(a.id))?.origin_at).toBe(js);
  });

  test("a dissolved plan does not move", async () => {
    const a = await createActivity({ start_at: S, end_at: E });
    const p = await createPlan("Plan", S, [a.id]);
    await ungroupAndDeleteMember(a.id);
    await shiftPlanInstance(p.id, 60_000);
    expect((await listAllActivities())[0].start_at).toBe(S);
  });
});

describe("plan writes are one transaction (CQ-5.6d)", () => {
  test("delete all: a failure keeps every member and the plan", async () => {
    const a = await createActivity({ start_at: S, end_at: E });
    const b = await createActivity({ start_at: E, end_at: E });
    const p = await createPlan("Plan", S, [a.id, b.id]);
    failNextBatchAt(2);
    await expect(deleteWholePlanInstance(p.id)).rejects.toThrow("injected failure");
    expect(await listActivities()).toHaveLength(2);
    expect((await livePlanOf(a.id))?.id).toBe(p.id);
  });

  test("insert group: activities with tags and the plan, in member order; name trimmed; earliest selected", async () => {
    const tag = await createCategory({ name: "Work" });
    const g = await createGroup();
    await updateGroupName(g.id, "Morning");
    await insertMember(g.id, { topic: "Run", colour: "#111111", note: "n", category_ids: [tag.id], offset_min: 30, duration_min: 30 });
    await insertMember(g.id, { topic: "Wake", colour: "#222222", note: null, category_ids: [], offset_min: 0, duration_min: 0 });
    const uuid = (await usePlans().insertGroup(g.id)).uuid;
    const rows = await listActivities();
    expect(rows.find((r) => r.uuid === uuid)?.topic).toBe("Wake");
    const [plan] = await listAllPlanInstances();
    expect(plan.name).toBe("Morning");
    expect((await planActivities(plan.id)).map((r) => [r.topic, r.note, r.category_ids])).toEqual([
      ["Run", "n", [tag.id]],
      ["Wake", null, []],
    ]);
  });

  test("insert group: a failure writes nothing", async () => {
    const g = await createGroup();
    await insertMember(g.id, { topic: "Run", colour: "#111111", note: null, category_ids: [], offset_min: 0, duration_min: 30 });
    failNextBatchAt(2);
    await expect(usePlans().insertGroup(g.id)).rejects.toThrow("injected failure");
    expect(await listAllActivities()).toEqual([]);
    expect(await listAllPlanInstances()).toEqual([]);
  });
});

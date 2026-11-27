// IPC budgets (V3.3 T36): exact JS → Rust calls per user action. Each entry is one round trip
// in the app. A change that adds a call fails here; a change that removes one updates its pin.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { callsOf } from "../support/ipcLog";
import { createActivity, updateActivity } from "../../src/lib/db/activities";
import { createCategory, moveCategory, softDeleteCategoryTree } from "../../src/lib/db/categories";
import { createTemplate, reorderTemplates, updateTemplate } from "../../src/lib/db/templates";
import { createGroup, insertMember, reorderGroups, softDeleteMember, updateMember } from "../../src/lib/db/groups";
import { deleteWholePlanInstance, shiftPlanInstance } from "../../src/lib/db/planInstances";
import { createPlan } from "../support/plans";
import { usePlans } from "../../src/composables/usePlans";
import { useActivities } from "../../src/composables/useActivities";
import { HOME_HISTORY, clearAllHistories } from "../../src/composables/canvasHistory";
import { useCanvasHistory } from "../../src/composables/useCanvasHistory";
import { endSession } from "../../src/composables/positionSession";
import { buildExportBundle } from "../../src/lib/sync/exportImport";

const S = "2026-01-01T00:00:00.000Z";
const E = "2026-01-01T01:00:00.000Z";

beforeEach(async () => {
  await freshDb();
  clearAllHistories();
});

async function member(groupId: number, tags: number[] = []) {
  return insertMember(groupId, { topic: "Run", colour: "#123456", note: null, category_ids: tags, offset_min: 0, duration_min: 30 });
}

async function plan() {
  const a = await createActivity({ start_at: S, end_at: E });
  const b = await createActivity({ start_at: E, end_at: "open" });
  return createPlan("Plan", S, [a.id, b.id]);
}

describe("editor saves", () => {
  test("activity field save", async () => {
    const a = await createActivity({ start_at: S, end_at: E });
    expect.soft(await callsOf(() => updateActivity(a.id, { topic: "Typing" }))).toEqual(["select"]);
  });

  test("activity tag save", async () => {
    const tag = await createCategory({ name: "Work" });
    const a = await createActivity({ start_at: S, end_at: E });
    expect.soft(await callsOf(() => updateActivity(a.id, { category_ids: [tag.id] }))).toEqual(["db_batch", "select"]);
  });

  test("template field save", async () => {
    const t = await createTemplate();
    expect.soft(await callsOf(() => updateTemplate(t.id, { topic: "Typing" }))).toEqual(["select"]);
  });

  test("member field save", async () => {
    const g = await createGroup();
    const m = await member(g.id);
    expect.soft(await callsOf(() => updateMember(m.id, { topic: "Typing" }))).toEqual(["db_batch", "select"]);
  });
});

describe("creates", () => {
  test("activity / template / group / category", async () => {
    expect.soft(await callsOf(() => createActivity({ start_at: S, end_at: E }))).toEqual(["select", "select"]);
    expect.soft(await callsOf(() => createTemplate())).toEqual(["select", "select", "select"]);
    expect.soft(await callsOf(() => createGroup())).toEqual(["select", "select"]);
    expect.soft(await callsOf(() => createCategory({ name: "Work" }))).toEqual(["select", "select"]);
  });

  test("member insert (with tags) and delete", async () => {
    const tag = await createCategory({ name: "Work" });
    const g = await createGroup();
    const m = await member(g.id);
    expect.soft(await callsOf(() => member(g.id, [tag.id]))).toEqual(["select", "db_batch", "select"]);
    expect.soft(await callsOf(() => softDeleteMember(m.id))).toEqual(["db_batch"]);
  });
});

describe("set-based writes", () => {
  test("category move among three siblings; tree delete", async () => {
    const a = await createCategory({ name: "A" });
    await createCategory({ name: "B" });
    const c = await createCategory({ name: "C" });
    await createCategory({ name: "A1", parent_id: a.id });
    expect.soft(await callsOf(() => moveCategory(c.id, null, a.id))).toEqual(["select", "db_batch"]);
    // T39: the tree and the member tags are read in parallel (which groups get stamped).
    expect.soft(await callsOf(() => softDeleteCategoryTree(a.id))).toEqual(["select", "select", "db_batch"]);
  });

  test("Library reorder: templates, groups (T55)", async () => {
    const [a, b] = [await createTemplate(), await createTemplate()];
    expect.soft(await callsOf(() => reorderTemplates([b.id, a.id]))).toEqual(["db_batch"]);
    const [g, h] = [await createGroup(), await createGroup()];
    expect.soft(await callsOf(() => reorderGroups([h.id, g.id]))).toEqual(["db_batch"]);
  });

  test("plan shift / delete all (two members)", async () => {
    const p = await plan();
    expect.soft(await callsOf(() => shiftPlanInstance(p.id, 15 * 60_000))).toEqual(["db_batch"]);
    expect.soft(await callsOf(() => deleteWholePlanInstance(p.id))).toEqual(["db_batch"]);
  });

  test("insert a two-member group on Home", async () => {
    const tag = await createCategory({ name: "Work" });
    const g = await createGroup();
    await member(g.id, [tag.id]);
    await member(g.id);
    expect.soft(await callsOf(() => usePlans().insertGroup(g.id))).toEqual(["select", "select", "db_batch", "select"]);
  });

  test("undo, redo, and a jump over both steps of a plan (V3.4 T63 Q18)", async () => {
    const p = await plan();
    await Promise.all([useActivities().refresh(), usePlans().refresh()]);
    await usePlans().shift(p.id, 15 * 60_000);
    await usePlans().deleteAll(p.id);
    const h = useCanvasHistory();
    expect.soft(await callsOf(() => h.undo(HOME_HISTORY))).toEqual(["db_batch"]);
    expect.soft(await callsOf(() => h.redo(HOME_HISTORY))).toEqual(["db_batch"]);
    expect.soft(await callsOf(() => h.moveTo(HOME_HISTORY, 0))).toEqual(["db_batch"]);
  });
});

describe("canvas position sessions (V3.4 T68)", () => {
  test("20 moves of one activity: no call while held, one batch when the session ends", async () => {
    const a = await createActivity({ start_at: S, end_at: E, start_col: 0, end_col: 0 });
    await useActivities().refresh();
    const at = (min: number) => new Date(Date.parse(S) + min * 60_000).toISOString();
    expect.soft(await callsOf(async () => {
      for (let i = 1; i <= 20; i++) useActivities().hold(a.id, { start_at: at(i), end_at: at(60 + i) });
    })).toEqual([]);
    expect.soft(await callsOf(() => endSession())).toEqual(["db_batch"]);
  });

  test("a session that ends where it started: no call", async () => {
    const a = await createActivity({ start_at: S, end_at: E, start_col: 0, end_col: 0 });
    await useActivities().refresh();
    useActivities().hold(a.id, { start_col: 1, end_col: 1 });
    useActivities().hold(a.id, { start_col: 0, end_col: 0 });
    expect.soft(await callsOf(() => endSession())).toEqual([]);
  });
});

describe("reads", () => {
  test("export with two groups and two plans", async () => {
    for (let i = 0; i < 2; i++) {
      const g = await createGroup();
      await member(g.id);
      await plan();
    }
    expect.soft(await callsOf(() => buildExportBundle())).toEqual(Array(7).fill("select"));
  });
});

// DB smoke + characterization (V3.3 T31): categories, templates, groups, plan instances.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freshDb } from "../support/db";
import {
  createCategory,
  listAllCategories,
  listLiveCategories,
  moveCategory,
  softDeleteCategoryTree,
  updateCategory,
} from "../../src/lib/db/categories";
import { createTemplate, listLiveTemplates, reorderTemplates, softDeleteTemplate, updateTemplate } from "../../src/lib/db/templates";
import {
  countLiveMembers,
  createGroup,
  createMember,
  insertMember,
  listLiveGroups,
  listLiveMembers,
  reorderGroups,
  softDeleteGroup,
  softDeleteMember,
  updateGroupName,
  updateMember,
} from "../../src/lib/db/groups";
import {
  deleteWholePlanInstance,
  listLivePlans,
  shiftPlanInstance,
  ungroupAndDeleteMember,
  ungroupPlanInstance,
} from "../../src/lib/db/planInstances";
import { createActivity, listActivities, updateActivity } from "../../src/lib/db/activities";
import { COLOUR_CYCLE } from "../../src/lib/timeline/colourCycle";
import { failNextBatchAt } from "../support/tauriCore";
import { createPlan, livePlanOf, planActivities } from "../support/plans";

beforeEach(freshDb);

describe("categories", () => {
  test("create defaults; nest to grandchild; fourth tier rejected", async () => {
    const work = await createCategory({ name: "  " });
    expect(work).toMatchObject({ name: "untitled", colour: COLOUR_CYCLE[0], parent_id: null, sort_order: 1 });
    const dev = await createCategory({ name: "Dev", parent_id: work.id });
    const rust = await createCategory({ name: "Rust", parent_id: dev.id });
    await expect(createCategory({ name: "Too deep", parent_id: rust.id })).rejects.toThrow("grandchild");
  });

  test("rename / recolour; move reorders siblings", async () => {
    const a = await createCategory({ name: "A" });
    const b = await createCategory({ name: "B" });
    const c = await createCategory({ name: "C" });
    expect(await updateCategory(a.id, { name: "A2", colour: null })).toMatchObject({ name: "A2", colour: null });
    await moveCategory(c.id, null, a.id);
    expect((await listLiveCategories()).map((r) => r.name)).toEqual(["C", "A2", "B"]);
    await moveCategory(b.id, c.id, null);
    expect((await listLiveCategories()).find((r) => r.id === b.id)?.parent_id).toBe(c.id);
    expect(b.id).toBeGreaterThan(0);
  });

  test("delete subtree tombstones descendants and strips their tags everywhere", async () => {
    const work = await createCategory({ name: "Work" });
    const dev = await createCategory({ name: "Dev", parent_id: work.id });
    const keep = await createCategory({ name: "Keep" });
    const ao = await createActivity({ start_at: "2026-01-01T00:00:00.000Z", end_at: "2026-01-01T01:00:00.000Z" });
    await updateActivity(ao.id, { category_ids: [dev.id, keep.id] });
    const tpl = await createTemplate();
    await updateTemplate(tpl.id, { category_ids: [dev.id, keep.id] });
    await softDeleteCategoryTree(work.id);
    expect((await listLiveCategories()).map((r) => r.name)).toEqual(["Keep"]);
    expect((await listAllCategories()).filter((r) => r.deleted_at).map((r) => r.name).sort()).toEqual(["Dev", "Work"]);
    expect((await listActivities())[0].category_ids).toEqual([keep.id]);
    expect((await listLiveTemplates())[0].category_ids).toEqual([keep.id]);
  });

  test("CQ-5.6a: deleting a tree is one transaction — a failure deletes nothing", async () => {
    const work = await createCategory({ name: "Work" });
    const dev = await createCategory({ name: "Dev", parent_id: work.id });
    const ao = await createActivity({ start_at: "2026-01-01T00:00:00.000Z", end_at: "2026-01-01T01:00:00.000Z" });
    await updateActivity(ao.id, { category_ids: [dev.id] });
    failNextBatchAt(5);
    await expect(softDeleteCategoryTree(work.id)).rejects.toThrow("injected failure");
    expect((await listLiveCategories()).map((r) => r.name)).toEqual(["Work", "Dev"]);
    expect((await listActivities())[0].category_ids).toEqual([dev.id]);
  });

  describe("delete bumps updated_at on every row that loses a tag (T32)", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    test("activities and templates, whatever the tag's position; untouched rows keep their stamp", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const T1 = "2026-03-01T00:00:00.000Z";
      const T2 = "2026-03-02T00:00:00.000Z";
      vi.setSystemTime(new Date(T1));
      const gone = await createCategory({ name: "Gone" });
      const keep = await createCategory({ name: "Keep" });
      const second = await createActivity({ start_at: T1, end_at: T1 });
      const untouched = await createActivity({ start_at: T1, end_at: T1 });
      await updateActivity(second.id, { category_ids: [keep.id, gone.id] }); // deleted tag is not the first
      await updateActivity(untouched.id, { category_ids: [keep.id] });
      const tpl = await createTemplate();
      await updateTemplate(tpl.id, { category_ids: [keep.id, gone.id] });
      vi.setSystemTime(new Date(T2));
      await softDeleteCategoryTree(gone.id);
      const rows = await listActivities();
      expect(rows.map((r) => [r.id, r.category_ids, r.updated_at])).toEqual([
        [second.id, [keep.id], T2],
        [untouched.id, [keep.id], T1],
      ]);
      expect((await listLiveTemplates())[0]).toMatchObject({ category_ids: [keep.id], updated_at: T2 });
    });
  });
});

describe("templates", () => {
  test("create cycles colour; update trims topic; delete hides", async () => {
    const a = await createTemplate();
    const b = await createTemplate();
    expect([a.colour, b.colour]).toEqual([COLOUR_CYCLE[0], COLOUR_CYCLE[1]]);
    expect(await updateTemplate(a.id, { topic: "   ", note: "n" })).toMatchObject({ topic: "untitled", note: "n" });
    await softDeleteTemplate(b.id);
    expect((await listLiveTemplates()).map((t) => t.id)).toEqual([a.id]);
  });

  test("a new order reads back in that order, stamped; deleted rows are left alone (T55)", async () => {
    const [a, b, c, gone] = [await createTemplate(), await createTemplate(), await createTemplate(), await createTemplate()];
    await softDeleteTemplate(gone.id);
    const stamp = await reorderTemplates([c.id, a.id, b.id, gone.id]);
    const live = await listLiveTemplates();
    expect(live.map((t) => [t.id, t.sort_order, t.updated_at])).toEqual([
      [c.id, 1, stamp],
      [a.id, 2, stamp],
      [b.id, 3, stamp],
    ]);
  });
});

describe("groups", () => {
  test("a group member fits in seven days, including single-field edits and the final Dot", async () => {
    const group = await createGroup();
    const last = await createMember(group.id, { offset_min: 10075, duration_min: 30 });
    expect(last).toMatchObject({ offset_min: 10075, duration_min: 5 });
    expect(await updateMember(last.id, { offset_min: 10079 })).toMatchObject({ offset_min: 10075, duration_min: 5 });
    expect(await updateMember(last.id, { offset_min: 10065, duration_min: 25 })).toMatchObject({ offset_min: 10065, duration_min: 15 });
    expect(await updateMember(last.id, { offset_min: 10081, duration_min: 0 })).toMatchObject({ offset_min: 10080, duration_min: 0 });
    expect(await updateMember(last.id, { duration_min: 30 })).toMatchObject({ offset_min: 10080, duration_min: 0 });
  });

  test("group + members: blank, from bank, update, delete, count", async () => {
    const g = await createGroup();
    expect(await updateGroupName(g.id, " Morning ")).toMatchObject({ name: "Morning" });
    const tag = await createCategory({ name: "Tag" });
    const m1 = await createMember(g.id, { offset_min: -10, duration_min: 30 });
    expect(m1).toMatchObject({ topic: "untitled", offset_min: 0, duration_min: 30, colour: COLOUR_CYCLE[0], sort_order: 1 });
    const m2 = await insertMember(g.id, { topic: " Run ", colour: "#123456", note: null, category_ids: [tag.id], offset_min: 30, duration_min: 0 });
    expect(m2).toMatchObject({ topic: "Run", colour: "#123456", category_ids: [tag.id], sort_order: 2 });
    expect(await updateMember(m1.id, { duration_min: -5, topic: "Warm" })).toMatchObject({ duration_min: 0, topic: "Warm" });
    await softDeleteMember(m2.id);
    expect(await countLiveMembers(g.id)).toBe(1);
    expect((await listLiveMembers(g.id)).map((m) => m.id)).toEqual([m1.id]);
    expect((await listLiveGroups()).map((x) => x.id)).toEqual([g.id]);
  });

  test("a new order reads back in that order, stamped; deleted rows are left alone (T55)", async () => {
    const [a, b, gone] = [await createGroup(), await createGroup(), await createGroup()];
    await softDeleteGroup(gone.id);
    const stamp = await reorderGroups([b.id, gone.id, a.id]);
    const live = await listLiveGroups();
    expect(live.map((g) => [g.id, g.updated_at])).toEqual([
      [b.id, stamp],
      [a.id, stamp],
    ]);
  });
});

describe("plan instances", () => {
  async function plan() {
    const a = await createActivity({ start_at: "2026-01-01T00:00:00.000Z", end_at: "2026-01-01T01:00:00.000Z" });
    const b = await createActivity({ start_at: "2026-01-01T01:00:00.000Z", end_at: "open" });
    const p = await createPlan("Plan", "2026-01-01T00:00:00.000Z", [a.id, b.id]);
    return { a, b, p };
  }

  test("create links members in order; shift moves origin and members, keeps Doing open", async () => {
    const { a, b, p } = await plan();
    expect((await listLivePlans()).map((x) => [x.id, x.member_ids])).toEqual([[p.id, [a.id, b.id]]]);
    await shiftPlanInstance(p.id, 30 * 60_000);
    expect((await planActivities(p.id)).map((r) => [r.start_at, r.end_at])).toEqual([
      ["2026-01-01T00:30:00.000Z", "2026-01-01T01:30:00.000Z"],
      ["2026-01-01T01:30:00.000Z", "open"],
    ]);
    expect((await livePlanOf(a.id))?.origin_at).toBe("2026-01-01T00:30:00.000Z");
  });

  test("ungroup keeps activities; delete-one dissolves then deletes one; delete-all deletes every member", async () => {
    const first = await plan();
    await ungroupPlanInstance(first.p.id);
    expect(await livePlanOf(first.a.id)).toBeNull();
    expect(await listActivities()).toHaveLength(2);

    const second = await plan();
    await ungroupAndDeleteMember(second.a.id);
    expect(await livePlanOf(second.b.id)).toBeNull();
    expect(await listActivities()).toHaveLength(3);

    const third = await plan();
    await deleteWholePlanInstance(third.p.id);
    expect(await listActivities()).toHaveLength(3);
  });
});

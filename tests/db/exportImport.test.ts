// DB round trip (V3.3 T31, bundle v3 in T32, v4 in V3.4 T62): export → import on in-memory SQLite.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { applyImportBundle, buildExportBundle } from "../../src/lib/sync/exportImport";
import { parseExportBundle, stringifyExportBundle } from "../../src/lib/sync/bundle";
import { createActivity, listActivities, updateActivity } from "../../src/lib/db/activities";
import { createCategory, listAllCategories, listLiveCategories, moveCategory } from "../../src/lib/db/categories";
import { buildCategoryTree, flattenTree } from "../../src/lib/categories/nest";
import { failNextBackup, failNextBatchAt } from "../support/tauriCore";
import { commandLog, ipcLog } from "../support/ipcLog";
import { createTemplate, listLiveTemplates, updateTemplate } from "../../src/lib/db/templates";
import { createGroup, insertMember, listLiveGroups, listLiveMembers } from "../../src/lib/db/groups";
import { listLivePlans } from "../../src/lib/db/planInstances";
import { createPlan } from "../support/plans";

beforeEach(freshDb);

async function seed() {
  const work = await createCategory({ name: "Work" });
  const dev = await createCategory({ name: "Dev", parent_id: work.id });
  const a = await createActivity({ start_at: "2026-01-01T00:00:00.000Z", end_at: "2026-01-01T01:00:00.000Z", topic: "Code" });
  await updateActivity(a.id, { category_ids: [dev.id, work.id], start_col: 2, end_col: 0, turn_min: 20, start_slot: 1, end_slot: -1 });
  const b = await createActivity({ start_at: "2026-01-01T01:00:00.000Z", end_at: "open", topic: "Doing" });
  const t = await createTemplate();
  await updateTemplate(t.id, { topic: "Tpl", category_ids: [work.id] });
  const g = await createGroup();
  await insertMember(g.id, { topic: "Run", colour: "#123456", note: null, category_ids: [dev.id], offset_min: 0, duration_min: 30, start_col: 1, end_col: 1, start_slot: -1, end_slot: 0 });
  await createPlan("Plan", "2026-01-01T00:00:00.000Z", [a.id, b.id]);
  return { a, work, dev };
}

/** Everything a user sees, with tags by name (ids change on replace import). */
async function snapshot() {
  const cats = await listLiveCategories();
  const names = (ids: number[]) => ids.map((id) => cats.find((c) => c.id === id)?.name);
  return {
    activities: (await listActivities()).map((r) => ({
      uuid: r.uuid,
      topic: r.topic,
      end: r.end_at,
      tags: names(r.category_ids),
      line: [r.start_col, r.end_col, r.turn_min, r.start_slot, r.end_slot],
    })),
    categories: cats.map((c) => [c.name, c.parent_id != null]),
    templates: (await listLiveTemplates()).map((t) => [t.topic, names(t.category_ids)]),
    members: (await Promise.all((await listLiveGroups()).map((g) => listLiveMembers(g.id)))).flat().map((m) => [m.topic, names(m.category_ids), m.start_col, m.end_col, m.turn_min, m.start_slot, m.end_slot]),
    planLinks: (await listLivePlans()).flatMap((p) => p.member_ids).length,
  };
}

describe("export → replace import", () => {
  test("CQ-B.1: everything survives, activity tags included, in pick order", async () => {
    await seed();
    const before = await snapshot();
    const text = stringifyExportBundle(await buildExportBundle());
    expect(JSON.parse(text).format_version).toBe(5);
    await freshDb();
    const stats = await applyImportBundle(parseExportBundle(text), "replace");
    expect(stats).toMatchObject({ activitiesInserted: 2, categoriesInserted: 2, templatesInserted: 1, groupsInserted: 1, plansInserted: 1 });
    expect(before.activities.map((a) => a.tags)).toEqual([["Dev", "Work"], []]);
    expect(before.activities.map((a) => a.line)).toEqual([[2, 0, 20, 1, -1], [null, null, null, 0, 0]]);
    expect(before.members).toEqual([["Run", ["Dev"], 1, 1, null, -1, 0]]);
    expect(await snapshot()).toEqual(before);
  });

  test("a version 3 file imports its rows unplaced, in the centre slot (V3.4 T62, T69)", async () => {
    await seed();
    const v3 = JSON.parse(stringifyExportBundle(await buildExportBundle()));
    v3.format_version = 3;
    const unplace = (row: Record<string, unknown>) => ["start_col", "end_col", "turn_min", "start_slot", "end_slot"].forEach((k) => delete row[k]);
    v3.activities.forEach(unplace);
    v3.group_templates[0].members.forEach(unplace);
    await freshDb();
    await applyImportBundle(parseExportBundle(JSON.stringify(v3)), "replace");
    const after = await snapshot();
    expect(after.activities.map((a) => a.line)).toEqual([[null, null, null, 0, 0], [null, null, null, 0, 0]]);
    expect(after.members).toEqual([["Run", ["Dev"], null, null, null, 0, 0]]);
  });
});

describe("merge import", () => {
  test("older rows are skipped; newer rows replace, tags included; unknown rows insert", async () => {
    const { a, work, dev } = await seed();
    const bundle = await buildExportBundle();
    const newer = "2099-01-01T00:00:00.000Z";
    bundle.activities = [
      { ...bundle.activities[0], topic: "Remote", category_uuids: [work.uuid], updated_at: newer },
      { ...bundle.activities[1], updated_at: "2000-01-01T00:00:00.000Z" },
      { ...bundle.activities[0], uuid: "brand-new", topic: "New", updated_at: newer },
    ];
    bundle.plan_instances = [];
    const stats = await applyImportBundle(bundle, "merge");
    expect(stats).toMatchObject({ activitiesUpdated: 1, activitiesSkipped: 1, activitiesInserted: 1 });
    const rows = await listActivities();
    expect(rows.find((r) => r.uuid === a.uuid)).toMatchObject({ topic: "Remote", category_ids: [work.id] });
    expect(rows.find((r) => r.uuid === "brand-new")?.category_ids).toEqual([dev.id, work.id]);
  });

  test("links to a category the file marks deleted are skipped", async () => {
    const { a, work, dev } = await seed();
    const bundle = await buildExportBundle();
    const newer = "2099-01-01T00:00:00.000Z";
    bundle.categories = bundle.categories.map((c) => (c.uuid === dev.uuid ? { ...c, updated_at: newer, deleted_at: newer } : c));
    bundle.activities = [{ ...bundle.activities[0], updated_at: newer }];
    bundle.plan_instances = [];
    await applyImportBundle(bundle, "merge");
    expect((await listActivities()).find((r) => r.uuid === a.uuid)?.category_ids).toEqual([work.id]);
  });
});

/** Category tree as the user sees it: name, depth, in tree order. */
async function tree() {
  return flattenTree(buildCategoryTree(await listLiveCategories())).map((n) => `${"  ".repeat(n.depth)}${n.category.name}`);
}

describe("safe import (T33)", () => {
  test("backup first, then one batch; a failed backup writes nothing", async () => {
    await seed();
    const bundle = await buildExportBundle();
    bundle.activities[0] = { ...bundle.activities[0], topic: "Remote", updated_at: "2099-01-01T00:00:00.000Z" };
    ipcLog.length = 0;
    await applyImportBundle(bundle, "merge");
    expect(commandLog()).toEqual(["db_backup", "db_batch"]);
    const before = await snapshot();
    ipcLog.length = 0;
    failNextBackup("disk full");
    await expect(applyImportBundle(bundle, "replace")).rejects.toThrow("disk full");
    expect(commandLog()).toEqual(["db_backup"]);
    expect(await snapshot()).toEqual(before);
  });

  test("replace import rolls back completely, wipe included, when a write fails midway", async () => {
    await seed();
    const before = await snapshot();
    const bundle = await buildExportBundle();
    failNextBatchAt(20); // after the wipe statements and some inserts
    await expect(applyImportBundle(bundle, "replace")).rejects.toThrow("injected failure");
    expect(await snapshot()).toEqual(before);
  });

  test("merge import rolls back completely when a write fails midway", async () => {
    await seed();
    const before = await snapshot();
    const bundle = await buildExportBundle();
    const newer = "2099-01-01T00:00:00.000Z";
    bundle.activities = bundle.activities.map((a) => ({ ...a, topic: "Changed", updated_at: newer }));
    failNextBatchAt(3);
    await expect(applyImportBundle(bundle, "merge")).rejects.toThrow("injected failure");
    expect(await snapshot()).toEqual(before);
  });

  test("replace import keeps sibling order and the file's category stamps", async () => {
    const a = await createCategory({ name: "A" });
    await createCategory({ name: "B" });
    const c = await createCategory({ name: "C" });
    await createCategory({ name: "A1", parent_id: a.id });
    await createCategory({ name: "A2", parent_id: a.id });
    await moveCategory(c.id, null, a.id); // C, A, B
    const stamps = async () => (await listAllCategories()).map((r) => [r.name, r.updated_at]).sort();
    const beforeTree = await tree();
    const beforeStamps = await stamps();
    const text = stringifyExportBundle(await buildExportBundle());
    await freshDb();
    await applyImportBundle(parseExportBundle(text), "replace");
    expect(beforeTree).toEqual(["C", "A", "  A1", "  A2", "B"]);
    expect(await tree()).toEqual(beforeTree);
    expect(await stamps()).toEqual(beforeStamps);
  });

  test("an older file row does not move a local category; a newer one does", async () => {
    const { dev } = await seed();
    const home = await createCategory({ name: "Home" });
    const bundle = await buildExportBundle();
    const underHome = (updated_at: string) =>
      bundle.categories.map((c) => (c.uuid === dev.uuid ? { ...c, parent_uuid: home.uuid, updated_at } : c));
    await applyImportBundle({ ...bundle, categories: underHome("2000-01-01T00:00:00.000Z") }, "merge");
    expect(await tree()).toEqual(["Work", "  Dev", "Home"]);
    await applyImportBundle({ ...bundle, categories: underHome("2099-01-01T00:00:00.000Z") }, "merge");
    expect(await tree()).toEqual(["Work", "Home", "  Dev"]);
  });

  test("a merge that would nest deeper than grandchild is rejected before any write", async () => {
    const p = await createCategory({ name: "P" });
    const q = await createCategory({ name: "Q", parent_id: p.id });
    const r = await createCategory({ name: "R", parent_id: q.id });
    const bundle = await buildExportBundle();
    const old = "2000-01-01T00:00:00.000Z";
    // In the file R is a root (older, so the local P › Q › R stays) and S hangs under R.
    bundle.categories = [
      ...bundle.categories.map((c) => (c.uuid === r.uuid ? { ...c, parent_uuid: null, updated_at: old } : c)),
      { uuid: "s", name: "S", colour: null, parent_uuid: r.uuid, updated_at: "2099-01-01T00:00:00.000Z", deleted_at: null },
    ];
    ipcLog.length = 0;
    await expect(applyImportBundle(bundle, "merge")).rejects.toThrow('category "S" would nest deeper than grandchild');
    expect(commandLog()).toEqual([]);
    expect(await tree()).toEqual(["P", "  Q", "    R"]);
  });
});

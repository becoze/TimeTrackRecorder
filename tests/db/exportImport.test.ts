// DB round trip (V3.3 T31, bundle v3 in T32, v4 in V3.4 T62): export → import on in-memory SQLite.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { freshDb } from "../support/db";
import { execSqlite } from "../support/sqlPlugin";
import { applyImportBundle, buildExportBundle } from "../../src/lib/sync/exportImport";
import { exportToFile, importFromFile } from "../../src/lib/sync/fileDialogs";
import { parseExportBundle, stringifyExportBundle } from "../../src/lib/sync/bundle";
import { createActivity, listActivities, listAllActivities, updateActivity } from "../../src/lib/db/activities";
import { createCategory, listAllCategories, listLiveCategories, moveCategory, softDeleteCategoryTree } from "../../src/lib/db/categories";
import { buildCategoryTree, flattenTree } from "../../src/lib/categories/nest";
import { useCategories } from "../../src/composables/useCategories";
import { failNextBackup, failNextBatchAt } from "../support/tauriCore";
import { commandLog, ipcLog } from "../support/ipcLog";
import { createTemplate, listAllTemplates, listLiveTemplates, reorderTemplates, softDeleteTemplate, updateTemplate } from "../../src/lib/db/templates";
import { createGroup, insertMember, listAllGroups, listLiveGroups, listLiveMembers, reorderGroups, softDeleteGroup, updateGroupName, updateMember } from "../../src/lib/db/groups";
import { deleteWholePlanInstance, listAllPlanInstances, listAllPlanMemberUuids, listLivePlans } from "../../src/lib/db/planInstances";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import type { ActivityObject, GroupTemplateMember } from "../../src/lib/models/types";
import { createPlan } from "../support/plans";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: vi.fn(), writeTextFile: vi.fn() }));

beforeEach(() => { vi.clearAllMocks(); });
beforeEach(freshDb);

test("template duration survives replace and merge, including clearing a duration", async () => {
  const row = await createTemplate();
  await updateTemplate(row.id, { duration_min: 35 });
  const bundle = parseExportBundle(stringifyExportBundle(await buildExportBundle()));
  expect(bundle.templates[0].duration_min).toBe(35);
  await freshDb();
  await applyImportBundle(bundle, "replace");
  expect((await listLiveTemplates())[0].duration_min).toBe(35);
  bundle.templates[0].duration_min = null;
  bundle.templates[0].updated_at = "2099-01-01T00:00:00.000Z";
  await applyImportBundle(bundle, "merge");
  expect((await listLiveTemplates())[0].duration_min).toBeNull();
  for (const duration_min of [-1, 0, 1.5, 10081]) {
    bundle.templates[0].duration_min = duration_min;
    expect(() => parseExportBundle(JSON.stringify(bundle))).toThrow(/duration_min/);
  }
});

async function seed() {
  const work = await createCategory({ name: "Work" });
  const dev = await createCategory({ name: "Dev", parent_id: work.id, colour: "#126734" });
  const a = await createActivity({
    start_at: "2026-01-01T00:12:34.567Z", end_at: "2026-01-01T01:00:00.000Z",
    topic: "Code", colour: "#234567", note: "Check **links**",
  });
  await updateActivity(a.id, { category_ids: [dev.id, work.id], start_col: 2, end_col: 0, turn_min: 20, start_slot: 1, end_slot: -1 });
  const b = await createActivity({ start_at: "2026-01-01T01:00:00.000Z", end_at: "open", topic: "Doing" });
  const template = await createTemplate();
  await updateTemplate(template.id, { topic: "Tpl", colour: "#453210", note: "From the bank", category_ids: [work.id] });
  const group = await createGroup();
  await updateGroupName(group.id, "Morning");
  // Both lists deliberately put the later start first.
  const run = await insertMember(group.id, {
    topic: "Run", colour: "#123456", note: "Outdoors", category_ids: [dev.id, work.id],
    offset_min: 45, duration_min: 32, start_col: 1, end_col: 3, turn_min: 12, start_slot: -1, end_slot: 1,
  });
  await insertMember(group.id, { topic: "Warm up", colour: "#654321", note: null, category_ids: [], offset_min: 5, duration_min: 10 });
  const plan = await createPlan("Plan", "2025-12-31T23:55:00.000Z", [b.id, a.id]);
  return { a, b, work, dev, template, group, run, plan };
}

function line(row: ActivityObject | GroupTemplateMember) {
  return [row.start_col, row.end_col, row.turn_min, row.start_slot, row.end_slot];
}

/** Read independently of the exporter. Compare UUIDs and list order across different local IDs.
 * Version 5 leaves activity created_at local and gives members their group's stamp. */
async function snapshot() {
  const categories = await listAllCategories();
  const categoryUuid = new Map(categories.map((c) => [c.id, c.uuid]));
  const tags = (ids: number[]) => ids.map((id) => categoryUuid.get(id));
  const activities = await listAllActivities();
  const activityUuid = new Map(activities.map((a) => [a.id, a.uuid]));
  const plans = await listLivePlans();
  const groups = await listAllGroups();
  const members = async (groupId: number) => (await listLiveMembers(groupId)).map((m) => ({
    uuid: m.uuid, topic: m.topic, colour: m.colour, note: m.note, tags: tags(m.category_ids),
    offset_min: m.offset_min, duration_min: m.duration_min, line: line(m),
  }));
  return {
    activities: activities.map(({ id: _id, created_at: _created, category_ids, ...row }) => ({
      ...row, tags: tags(category_ids),
    })),
    categories: Object.fromEntries(categories.map(({ id: _id, sort_order: _order, parent_id, ...row }) => [
      row.uuid, { ...row, parent: parent_id == null ? null : categoryUuid.get(parent_id) },
    ])),
    templates: (await listAllTemplates()).map(({ id: _id, sort_order: _order, category_ids, ...row }) => ({
      ...row, tags: tags(category_ids),
    })),
    groups: await Promise.all(groups.map(async ({ id, sort_order: _order, ...group }) => ({
      ...group, members: await members(id),
    }))),
    plans: (await listAllPlanInstances()).map(({ id, ...plan }) => ({
      ...plan, members: plans.find((p) => p.id === id)?.member_ids.map((key) => activityUuid.get(key)) ?? [],
    })),
  };
}

describe("export → replace import", () => {
  test("moving a branch keeps an old deletion readable even below the third level", async () => {
    const a = await createCategory({ name: "A" });
    const b = await createCategory({ name: "B", parent_id: a.id });
    const c = await createCategory({ name: "C", parent_id: b.id });
    const d = await createCategory({ name: "D" });
    const deletion = await softDeleteCategoryTree(c.id);
    expect((await buildExportBundle()).categories.find((r) => r.uuid === c.uuid)?.parent_uuid).toBe(b.uuid);
    await moveCategory(a.id, d.id, null);

    const file = parseExportBundle(stringifyExportBundle(await buildExportBundle()));
    expect(file.categories.find((r) => r.uuid === c.uuid)).toMatchObject({ deleted_at: deletion!.stamp, parent_uuid: null });
    await freshDb();
    await applyImportBundle(file, "replace");
    expect(await tree()).toEqual(["D", "  A", "    B"]);
    expect((await listAllCategories()).find((r) => r.uuid === c.uuid)?.deleted_at).toBe(deletion!.stamp);
  });

  test("turning a late Dot into a Line keeps its start and stops at the end of Day 7", async () => {
    const group = await createGroup();
    const dot = await insertMember(group.id, {
      topic: "Late", colour: "#123456", note: null, category_ids: [], offset_min: 10065, duration_min: 0,
    });
    const line = await updateMember(dot.id, { duration_min: 30 });
    const file = parseExportBundle(stringifyExportBundle(await buildExportBundle()));
    expect(line).toMatchObject({ offset_min: 10065, duration_min: 15 });
    await freshDb();
    await applyImportBundle(file, "replace");
    const [restored] = await listLiveGroups();
    expect(await listLiveMembers(restored.id)).toMatchObject([{ uuid: dot.uuid, offset_min: 10065, duration_min: 15 }]);
  });

  test("cancelling Export or Replace leaves files and local data alone", async () => {
    const { group } = await seed();
    vi.mocked(save).mockResolvedValueOnce(null);
    vi.mocked(open).mockResolvedValueOnce(null);
    expect(await exportToFile()).toBeNull();
    expect(await importFromFile("replace")).toBeNull();
    expect(writeTextFile).not.toHaveBeenCalled();
    expect(readTextFile).not.toHaveBeenCalled();
    expect(await listLiveGroups()).toMatchObject([{ uuid: group.uuid }]);
  });

  test("an old overrun is reported and limited in the exported copy only", async () => {
    const { group, run } = await seed();
    execSqlite(`UPDATE group_template_members SET offset_min = 10065, duration_min = 30 WHERE id = ${run.id}`);
    vi.mocked(save).mockResolvedValueOnce("sample.json");
    expect(await exportToFile()).toMatchObject({ path: "sample.json", limitedMembers: 1 });
    const [path, text] = vi.mocked(writeTextFile).mock.calls[0];
    expect(path).toBe("sample.json");
    const file = parseExportBundle(text);
    expect(file.group_templates[0].members[0]).toMatchObject({ uuid: run.uuid, offset_min: 10065, duration_min: 15 });
    expect((await listLiveMembers(group.id))[0].duration_min).toBe(30);

    await freshDb();
    vi.mocked(open).mockResolvedValueOnce(path);
    vi.mocked(readTextFile).mockResolvedValueOnce(text);
    expect(await importFromFile("replace")).toMatchObject({ path, mode: "replace", stats: { groupsInserted: 1 } });
    expect(readTextFile).toHaveBeenCalledWith(path);
    const [restored] = await listLiveGroups();
    expect(await listLiveMembers(restored.id)).toMatchObject([
      { uuid: run.uuid, duration_min: 15 },
      { topic: "Warm up", duration_min: 10 },
    ]);
  });

  test("Replace restores the file's rows, ordered links and deletions while keeping local settings", async () => {
    const { a, b, dev, work, run } = await seed();
    const gone = await seed();
    await deleteWholePlanInstance(gone.plan.id);
    await softDeleteTemplate(gone.template.id);
    await softDeleteGroup(gone.group.id);
    await softDeleteCategoryTree(gone.work.id);
    await setSetting("create_method", "draw");
    const before = await snapshot();
    expect(before.activities[0]).toMatchObject({
      tags: [dev.uuid, work.uuid], start_col: 2, end_col: 0, turn_min: 20, start_slot: 1, end_slot: -1,
    });
    expect(before.groups[0].members[0]).toMatchObject({ uuid: run.uuid, tags: [dev.uuid, work.uuid], line: [1, 3, 12, -1, 1] });
    expect(before.plans[0].members).toEqual([b.uuid, a.uuid]);
    const text = stringifyExportBundle(await buildExportBundle());
    expect(JSON.parse(text).format_version).toBe(6);
    await freshDb();
    await seed(); // unrelated local rows in every table, so Replace must actually wipe them
    await setSetting("create_method", "precision");
    const stats = await applyImportBundle(parseExportBundle(text), "replace");
    expect(stats).toMatchObject({ activitiesInserted: 4, categoriesInserted: 4, templatesInserted: 2, groupsInserted: 2, plansInserted: 2 });
    expect(await snapshot()).toEqual(before);
    expect(await getSetting("create_method")).toBe("precision");
  });

  test("Replace keeps the Library's custom template and group order", async () => {
    const firstTemplate = await createTemplate();
    const secondTemplate = await createTemplate();
    const firstGroup = await createGroup();
    const secondGroup = await createGroup();
    await reorderTemplates([secondTemplate.id, firstTemplate.id]);
    await reorderGroups([secondGroup.id, firstGroup.id]);

    const file = parseExportBundle(stringifyExportBundle(await buildExportBundle()));
    const templateOrder = [secondTemplate.uuid, firstTemplate.uuid];
    const groupOrder = [secondGroup.uuid, firstGroup.uuid];
    expect(file.templates.map((t) => t.uuid)).toEqual(templateOrder);
    expect(file.group_templates.map((g) => g.uuid)).toEqual(groupOrder);

    await freshDb();
    await applyImportBundle(file, "replace");
    expect((await listLiveTemplates()).map((t) => t.uuid)).toEqual(templateOrder);
    expect((await listLiveGroups()).map((g) => g.uuid)).toEqual(groupOrder);
  });

  test("a version 3 file imports its rows unplaced, in the centre slot (V3.4 T62, T69)", async () => {
    await seed();
    const v3 = JSON.parse(stringifyExportBundle(await buildExportBundle()));
    v3.format_version = 3;
    delete v3.templates[0].duration_min;
    const unplace = (row: Record<string, unknown>) => ["start_col", "end_col", "turn_min", "start_slot", "end_slot"].forEach((k) => delete row[k]);
    v3.activities.forEach(unplace);
    v3.group_templates[0].members.forEach(unplace);
    await freshDb();
    await applyImportBundle(parseExportBundle(JSON.stringify(v3)), "replace");
    const unplaced = [null, null, null, 0, 0];
    expect((await listActivities()).map(line)).toEqual([unplaced, unplaced]);
    const [group] = await listAllGroups();
    const members = await listLiveMembers(group.id);
    expect(members.map(line)).toEqual([unplaced, unplaced]);
    const [work, dev] = await listLiveCategories();
    expect(members[0]).toMatchObject({ topic: "Run", category_ids: [dev.id, work.id] });
  });
});

describe("merge import", () => {
  test("newer templates, groups and plans replace their old fields, tags and ordered members", async () => {
    const { a, b, dev, work, template, group, run, plan } = await seed();
    const bundle = await buildExportBundle();
    const updated_at = "2099-01-01T00:00:00.000Z";
    const newFields = { topic: "Remote", colour: "#006655", note: "New note", updated_at };
    bundle.templates[0] = { ...bundle.templates[0], ...newFields, category_uuids: [dev.uuid, work.uuid] };

    const incoming = bundle.group_templates[0];
    const [oldRun] = incoming.members;
    incoming.name = "Evening";
    incoming.updated_at = updated_at;
    incoming.members = [
      { ...oldRun, uuid: "new-member", topic: "Stretch", category_uuids: [] },
      { ...oldRun, topic: "Sprint", offset_min: 15, duration_min: 20, category_uuids: [work.uuid] },
    ];
    const origin_at = "2025-12-31T23:30:00.000Z";
    bundle.plan_instances[0] = { ...bundle.plan_instances[0], name: "Reordered", origin_at, member_uuids: [a.uuid, b.uuid], updated_at };

    const stats = await applyImportBundle(parseExportBundle(stringifyExportBundle(bundle)), "merge");
    expect(stats).toMatchObject({ templatesUpdated: 1, groupsUpdated: 1, plansUpdated: 1 });
    expect(await listAllTemplates()).toMatchObject([{ id: template.id, uuid: template.uuid, ...newFields, category_ids: [dev.id, work.id] }]);
    expect(await listAllGroups()).toMatchObject([{ id: group.id, uuid: group.uuid, name: "Evening", updated_at }]);
    expect(await listLiveMembers(group.id)).toMatchObject([
      { uuid: "new-member", topic: "Stretch", category_ids: [], updated_at },
      { uuid: run.uuid, topic: "Sprint", offset_min: 15, duration_min: 20, category_ids: [work.id], updated_at },
    ]);
    expect(await listLivePlans()).toMatchObject([
      { id: plan.id, uuid: plan.uuid, name: "Reordered", origin_at, member_ids: [a.id, b.id], updated_at },
    ]);
  });

  test("a newer plan deletion clears even stale member links and keeps the activities", async () => {
    const { a, b, plan } = await seed();
    const bundle = await buildExportBundle();
    const deleted_at = "2099-01-01T00:00:00.000Z";
    const [incoming] = bundle.plan_instances;
    expect(incoming.member_uuids).toEqual([b.uuid, a.uuid]);
    bundle.plan_instances = [{ ...incoming, updated_at: deleted_at, deleted_at }];

    await applyImportBundle(parseExportBundle(stringifyExportBundle(bundle)), "merge");
    expect(await listAllPlanInstances()).toMatchObject([{ uuid: plan.uuid, deleted_at }]);
    expect(await listAllPlanMemberUuids()).toEqual([]);
    expect((await listActivities()).map((row) => row.uuid)).toEqual([a.uuid, b.uuid]);
  });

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
  test.each(["local", "incoming"])("the %s branch survives its parent's deletion with tags and timestamps intact", async (branch) => {
    const parent = await createCategory({ name: "Parent" });
    const deleted = "2099-01-01T00:00:00.000Z";
    const deletion = await buildExportBundle();
    deletion.categories[0] = { ...deletion.categories[0], updated_at: deleted, deleted_at: deleted };
    const child = await createCategory({ name: "Child", parent_id: parent.id });
    const leaf = await createCategory({ name: "Leaf", parent_id: child.id });
    const activity = await createActivity({ start_at: "2026-01-01T00:00:00.000Z", end_at: "open" });
    await updateActivity(activity.id, { category_ids: [leaf.id, child.id] });
    const added = parseExportBundle(stringifyExportBundle(await buildExportBundle()));

    if (branch === "incoming") await applyImportBundle(deletion, "replace");
    await applyImportBundle(branch === "local" ? deletion : added, "merge");
    const stored = await listAllCategories();
    if (branch === "local") {
      expect(stored).toContainEqual(child); // The import never rewrites this local-only row.
      expect((await listActivities())[0].category_ids).toEqual([leaf.id, child.id]);
    }
    expect(await tree()).toEqual(["Child", "  Leaf"]);
    const next = parseExportBundle(stringifyExportBundle(await buildExportBundle()));
    expect(next.categories).toContainEqual(deletion.categories[0]);
    expect(next.categories).toContainEqual({ ...added.categories[1], parent_uuid: null });
    expect(next.categories).toContainEqual(added.categories[2]);
    expect(next.activities[0].category_uuids).toEqual([leaf.uuid, child.uuid]);
    expect(await listAllCategories()).toEqual(stored);
    await applyImportBundle(next, "replace");
    expect(await tree()).toEqual(["Child", "  Leaf"]);
    expect((await buildExportBundle()).activities).toEqual(next.activities);
  });

  test("an old hidden branch stays visible after an edit, a new grandchild and a move", async () => {
    const gone = await createCategory({ name: "Gone" });
    const root = await createCategory({ name: "Survivor", parent_id: gone.id });
    const child = await createCategory({ name: "Child", parent_id: root.id });
    execSqlite(`UPDATE categories SET deleted_at = updated_at WHERE id = ${gone.id}`);
    const cats = useCategories();
    await cats.refresh();
    const renamed = await cats.update(root.id, { name: "Renamed" });
    expect(renamed.parent_id).toBeNull();
    expect(cats.flat.value.map((r) => r.category.name)).toEqual(["Renamed", "Child"]);
    const leaf = await cats.create({ name: "Leaf", parent_id: child.id });
    await expect(cats.create({ name: "Too deep", parent_id: leaf.id })).rejects.toThrow("grandchild");
    const last = await cats.create({ name: "Last" });
    expect(last.sort_order).toBeGreaterThan(root.sort_order!);
    const stored = await listAllCategories();
    expect(stored.find((c) => c.id === root.id)?.parent_id).toBe(gone.id);
    const file = parseExportBundle(stringifyExportBundle(await buildExportBundle()));
    expect(await listAllCategories()).toEqual(stored);
    await applyImportBundle(file, "merge");
    expect(await listAllCategories()).toEqual(stored);

    await cats.move(last.id, null, root.id);
    expect(await tree()).toEqual(["Last", "Renamed", "  Child", "    Leaf"]);
    await applyImportBundle(file, "replace");
    expect(await tree()).toEqual(["Renamed", "  Child", "    Leaf", "Last"]);
  });

  test("opposite parent links from two deletions keep both winning rows and their timestamps", async () => {
    const a = await createCategory({ name: "Alpha" });
    const b = await createCategory({ name: "Beta", parent_id: a.id });
    await softDeleteCategoryTree(a.id);
    const bundle = await buildExportBundle();
    const [alpha, beta] = bundle.categories;
    const newer = "2099-01-01T00:00:00.000Z";
    const deleted = "2098-12-31T00:00:00.000Z";
    const older = "2000-01-01T00:00:00.000Z";
    const incoming = { ...alpha, name: "Remote Alpha", parent_uuid: b.uuid, updated_at: newer, deleted_at: deleted };
    bundle.categories = [incoming, { ...beta, parent_uuid: null, updated_at: older, deleted_at: older }];
    const file = parseExportBundle(stringifyExportBundle(bundle));

    const stats = await applyImportBundle(file, "merge");
    expect(stats).toMatchObject({ categoriesUpdated: 1, categoriesSkipped: 1 });
    expect(await listAllCategories()).toMatchObject([
      { uuid: a.uuid, parent_id: null, updated_at: newer, deleted_at: deleted },
      { uuid: b.uuid, parent_id: a.id, updated_at: beta.updated_at, deleted_at: beta.deleted_at },
    ]);
    const next = parseExportBundle(stringifyExportBundle(await buildExportBundle()));
    expect(next.categories).toEqual([{ ...incoming, parent_uuid: null }, beta]);
    await applyImportBundle(next, "replace");
    expect((await buildExportBundle()).categories).toEqual(next.categories);
  });

  test("export recovers deletions from an old loop without changing the database or live sibling order", async () => {
    const a = await createCategory({ name: "Alpha" });
    const b = await createCategory({ name: "Beta", parent_id: a.id });
    await softDeleteCategoryTree(a.id);
    const first = await createCategory({ name: "First" });
    const second = await createCategory({ name: "Second" });
    await moveCategory(second.id, null, first.id);
    const deletions = (await buildExportBundle()).categories.filter((row) => row.deleted_at != null);
    execSqlite(`UPDATE categories SET parent_id = ${b.id} WHERE id = ${a.id}`);
    const before = await listAllCategories();

    const file = parseExportBundle(stringifyExportBundle(await buildExportBundle()));
    expect(await listAllCategories()).toEqual(before);
    expect(file.categories.filter((row) => row.deleted_at != null)).toEqual(
      deletions.map((row) => ({ ...row, parent_uuid: null })),
    );
    await applyImportBundle(file, "replace");
    expect(await tree()).toEqual(["Second", "First"]);
    expect(await listAllCategories()).toHaveLength(4);
  });

  test("a merge creating a loop through a live category is refused before backup or writes", async () => {
    const a = await createCategory({ name: "Alpha" });
    const b = await createCategory({ name: "Beta", parent_id: a.id });
    const bundle = await buildExportBundle();
    const [alpha, beta] = bundle.categories;
    const newer = "2099-01-01T00:00:00.000Z";
    bundle.categories = [
      { ...alpha, parent_uuid: b.uuid, updated_at: newer, deleted_at: newer },
      { ...beta, parent_uuid: null, updated_at: "2000-01-01T00:00:00.000Z" },
    ];
    const file = parseExportBundle(stringifyExportBundle(bundle));
    const before = await listAllCategories();
    ipcLog.length = 0;
    await expect(applyImportBundle(file, "merge")).rejects.toThrow("would become its own ancestor");
    expect(commandLog()).toEqual([]);
    expect(await listAllCategories()).toEqual(before);
  });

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

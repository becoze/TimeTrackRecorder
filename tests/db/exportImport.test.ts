// DB round trip (V3.3 T31, bundle v3 in T32): export → import on in-memory SQLite.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { applyImportBundle, buildExportBundle } from "../../src/lib/sync/exportImport";
import { parseExportBundle, stringifyExportBundle } from "../../src/lib/sync/bundle";
import { createActivity, listActivities, updateActivity } from "../../src/lib/db/activities";
import { createCategory, listLiveCategories } from "../../src/lib/db/categories";
import { createTemplate, listLiveTemplates, updateTemplate } from "../../src/lib/db/templates";
import { createGroup, createMemberFromBank, listLiveGroups, listLiveMembers } from "../../src/lib/db/groups";
import { createPlanInstance, listLivePlanLinks } from "../../src/lib/db/planInstances";

beforeEach(freshDb);

async function seed() {
  const work = await createCategory({ name: "Work" });
  const dev = await createCategory({ name: "Dev", parent_id: work.id });
  const a = await createActivity({ start_at: "2026-01-01T00:00:00.000Z", end_at: "2026-01-01T01:00:00.000Z", topic: "Code" });
  await updateActivity(a.id, { category_ids: [dev.id, work.id] });
  const b = await createActivity({ start_at: "2026-01-01T01:00:00.000Z", end_at: "open", topic: "Doing" });
  const t = await createTemplate();
  await updateTemplate(t.id, { topic: "Tpl", category_ids: [work.id] });
  const g = await createGroup();
  await createMemberFromBank(g.id, { topic: "Run", colour: "#123456", note: null, category_ids: [dev.id] }, { offset_min: 0, duration_min: 30 });
  await createPlanInstance({ name: "Plan", origin_at: "2026-01-01T00:00:00.000Z", activityIds: [a.id, b.id] });
  return { a, work, dev };
}

/** Everything a user sees, with tags by name (ids change on replace import). */
async function snapshot() {
  const cats = await listLiveCategories();
  const names = (ids: number[]) => ids.map((id) => cats.find((c) => c.id === id)?.name);
  return {
    activities: (await listActivities()).map((r) => ({ uuid: r.uuid, topic: r.topic, end: r.end_at, tags: names(r.category_ids) })),
    categories: cats.map((c) => [c.name, c.parent_id != null]),
    templates: (await listLiveTemplates()).map((t) => [t.topic, names(t.category_ids)]),
    members: (await Promise.all((await listLiveGroups()).map((g) => listLiveMembers(g.id)))).flat().map((m) => [m.topic, names(m.category_ids)]),
    planLinks: (await listLivePlanLinks()).length,
  };
}

describe("export → replace import", () => {
  test("CQ-B.1: everything survives, activity tags included, in pick order", async () => {
    await seed();
    const before = await snapshot();
    const text = stringifyExportBundle(await buildExportBundle());
    expect(JSON.parse(text).format_version).toBe(3);
    await freshDb();
    const stats = await applyImportBundle(parseExportBundle(text), "replace");
    expect(stats).toMatchObject({ activitiesInserted: 2, categoriesInserted: 2, templatesInserted: 1, groupsInserted: 1, plansInserted: 1 });
    expect(before.activities.map((a) => a.tags)).toEqual([["Dev", "Work"], []]);
    expect(await snapshot()).toEqual(before);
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

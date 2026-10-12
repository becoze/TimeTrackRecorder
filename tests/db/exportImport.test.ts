// DB characterization (V3.3 T31): export → import round trip on in-memory SQLite.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { applyImportBundle, buildExportBundle } from "../../src/lib/sync/exportImport";
import { parseExportBundle, stringifyExportBundle } from "../../src/lib/sync/bundle";
import { createActivity, listActivities, listCategoryIdsForActivity, updateActivity } from "../../src/lib/db/activities";
import { createCategory, listLiveCategories } from "../../src/lib/db/categories";
import { createTemplate, listLiveTemplates, updateTemplate } from "../../src/lib/db/templates";
import { createGroup, createMemberFromBank, listLiveGroups, listLiveMembers } from "../../src/lib/db/groups";
import { createPlanInstance, listLivePlanLinks } from "../../src/lib/db/planInstances";

beforeEach(freshDb);

async function seed() {
  const work = await createCategory({ name: "Work" });
  const dev = await createCategory({ name: "Dev", parent_id: work.id });
  const a = await createActivity({ start_at: "2026-01-01T00:00:00.000Z", end_at: "2026-01-01T01:00:00.000Z", topic: "Code" });
  await updateActivity(a.id, { category_ids: [dev.id] });
  const b = await createActivity({ start_at: "2026-01-01T01:00:00.000Z", end_at: "open", topic: "Doing" });
  const t = await createTemplate();
  await updateTemplate(t.id, { topic: "Tpl", category_ids: [work.id] });
  const g = await createGroup();
  await createMemberFromBank(g.id, { topic: "Run", colour: "#123456", note: null, category_ids: [dev.id] }, { offset_min: 0, duration_min: 30 });
  await createPlanInstance({ name: "Plan", origin_at: "2026-01-01T00:00:00.000Z", activityIds: [a.id, b.id] });
  return { a };
}

async function snapshot() {
  const acts = await listActivities();
  return {
    activities: await Promise.all(acts.map(async (r) => ({ uuid: r.uuid, topic: r.topic, end: r.end_at, tags: await listCategoryIdsForActivity(r.id) }))),
    categories: (await listLiveCategories()).map((c) => [c.name, c.parent_id != null]),
    templates: (await listLiveTemplates()).map((t) => [t.topic, t.category_ids.length]),
    members: (await Promise.all((await listLiveGroups()).map((g) => listLiveMembers(g.id)))).flat().map((m) => [m.topic, m.category_ids.length]),
    planLinks: (await listLivePlanLinks()).length,
  };
}

describe("export → replace import", () => {
  test("PINNED: CQ-B.1 — everything survives except activity tags (fixed in T32)", async () => {
    await seed();
    const before = await snapshot();
    const text = stringifyExportBundle(await buildExportBundle());
    await freshDb();
    const stats = await applyImportBundle(parseExportBundle(text), "replace");
    const after = await snapshot();
    expect(stats).toMatchObject({ activitiesInserted: 2, categoriesInserted: 2, templatesInserted: 1, groupsInserted: 1, plansInserted: 1 });
    expect(after.categories).toEqual(before.categories);
    expect(after.templates).toEqual(before.templates);
    expect(after.members).toEqual(before.members);
    expect(after.planLinks).toBe(before.planLinks);
    expect(before.activities.map((a) => a.tags.length)).toEqual([1, 0]);
    expect(after.activities.map((a) => a.tags.length)).toEqual([0, 0]); // ← the bug
  });
});

describe("merge import", () => {
  test("older rows are skipped; newer rows replace; unknown rows insert", async () => {
    const { a } = await seed();
    const bundle = await buildExportBundle();
    const newer = "2099-01-01T00:00:00.000Z";
    bundle.activities = [
      { ...bundle.activities[0], topic: "Remote", updated_at: newer },
      { ...bundle.activities[1], updated_at: "2000-01-01T00:00:00.000Z" },
      { ...bundle.activities[0], uuid: "brand-new", topic: "New", updated_at: newer },
    ];
    bundle.plan_instances = [];
    const stats = await applyImportBundle(bundle, "merge");
    expect(stats).toMatchObject({ activitiesUpdated: 1, activitiesSkipped: 1, activitiesInserted: 1 });
    const rows = await listActivities();
    expect(rows.find((r) => r.uuid === a.uuid)?.topic).toBe("Remote");
    // PINNED: CQ-B.1 — the replaced row's first-tag column is cleared while its join rows stay
    const replaced = rows.find((r) => r.uuid === a.uuid)!;
    expect(replaced.category_id).toBeNull();
    expect(await listCategoryIdsForActivity(replaced.id)).toHaveLength(1);
  });
});

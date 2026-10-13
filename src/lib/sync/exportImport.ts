import {
  getActivityByUuid,
  insertActivityFromExport,
  listAllActivities,
  replaceActivityByUuid,
  wipeActivities,
  type UpsertActivityInput,
} from "../db/activities";
import {
  getCategoryByUuid,
  insertCategory,
  listAllCategories,
  replaceCategoryByUuid,
  setCategoryParentId,
  wipeCategories,
} from "../db/categories";
import {
  getTemplateByUuid,
  insertTemplate,
  listAllTemplates,
  replaceTemplateByUuid,
  wipeTemplates,
} from "../db/templates";
import {
  getGroupByUuid,
  insertGroupFromExport,
  listAllGroups,
  listLiveMembers,
  replaceGroupByUuid,
  wipeGroups,
  type UpsertGroupInput,
} from "../db/groups";
import {
  getPlanInstanceByUuid,
  insertPlanInstanceFromExport,
  listAllPlanInstances,
  memberActivityIds,
  replacePlanInstanceByUuid,
  wipePlanInstances,
} from "../db/planInstances";
import {
  defaultExportFilename,
  isNewerTimestamp,
  parseExportBundle,
  stringifyExportBundle,
} from "./bundle";
import type {
  ExportActivity,
  ExportBundle,
  ExportCategory,
  ExportTemplate,
  ExportGroup,
  ExportPlanInstance,
  ImportMode,
  ImportStats,
} from "./types";

function emptyStats(): ImportStats {
  return {
    activitiesInserted: 0,
    activitiesUpdated: 0,
    activitiesSkipped: 0,
    categoriesInserted: 0,
    categoriesUpdated: 0,
    categoriesSkipped: 0,
    templatesInserted: 0,
    templatesUpdated: 0,
    templatesSkipped: 0,
    groupsInserted: 0,
    groupsUpdated: 0,
    groupsSkipped: 0,
    plansInserted: 0,
    plansUpdated: 0,
    plansSkipped: 0,
  };
}

type CategoryRows = Awaited<ReturnType<typeof listAllCategories>>;

/** Tag ids → uuids, keeping pick order. */
function categoryUuidsOf(ids: number[], categories: CategoryRows): string[] {
  return ids
    .map((id) => categories.find((c) => c.id === id)?.uuid)
    .filter((u): u is string => u != null);
}

/** Tag uuids → local ids, keeping pick order; links to deleted categories are skipped. */
async function resolveCategoryIds(
  uuids: string[],
  owner: string,
): Promise<number[]> {
  const ids: number[] = [];
  for (const u of uuids) {
    const cat = await getCategoryByUuid(u);
    if (!cat) {
      throw new Error(
        `Invalid bundle: ${owner} category_uuids does not match any category`,
      );
    }
    if (!cat.deleted_at) ids.push(cat.id);
  }
  return ids;
}

async function exportGroupRow(
  group: Awaited<ReturnType<typeof listAllGroups>>[number],
  categories: CategoryRows,
): Promise<ExportGroup> {
  const members = await listLiveMembers(group.id);
  return {
    uuid: group.uuid,
    name: group.name,
    members: members.map((m) => ({
      uuid: m.uuid,
      colour: m.colour,
      topic: m.topic,
      note: m.note,
      category_uuids: categoryUuidsOf(m.category_ids, categories),
      offset_min: m.offset_min,
      duration_min: m.duration_min,
    })),
    updated_at: group.updated_at,
    deleted_at: group.deleted_at,
  };
}

export async function buildExportBundle(): Promise<ExportBundle> {
  const [activities, categories, templates, groups] = await Promise.all([
    listAllActivities(),
    listAllCategories(),
    listAllTemplates(),
    listAllGroups(),
  ]);

  const group_templates: ExportGroup[] = [];
  for (const group of groups) {
    group_templates.push(await exportGroupRow(group, categories));
  }

  return {
    format_version: 3,
    exported_at: new Date().toISOString(),
    activities: activities.map(
      (a): ExportActivity => ({
        uuid: a.uuid,
        topic: a.topic,
        colour: a.colour,
        start_at: a.start_at,
        end_at: a.end_at,
        note: a.note,
        category_uuids: categoryUuidsOf(a.category_ids, categories),
        updated_at: a.updated_at,
        deleted_at: a.deleted_at,
      }),
    ),
    categories: categories.map((c): ExportCategory => {
      const parent = c.parent_id
        ? categories.find((p) => p.id === c.parent_id)
        : undefined;
      return {
        uuid: c.uuid,
        name: c.name,
        colour: c.colour,
        parent_uuid: parent?.uuid ?? null,
        updated_at: c.updated_at,
        deleted_at: c.deleted_at,
      };
    }),
    templates: templates.map(
      (t): ExportTemplate => ({
        uuid: t.uuid,
        colour: t.colour,
        topic: t.topic,
        note: t.note,
        category_uuids: categoryUuidsOf(t.category_ids, categories),
        updated_at: t.updated_at,
        deleted_at: t.deleted_at,
      }),
    ),
    group_templates,
    plan_instances: await exportPlanInstances(),
  };
}

async function exportPlanInstances(): Promise<ExportPlanInstance[]> {
  const instances = await listAllPlanInstances();
  const out: ExportPlanInstance[] = [];
  for (const row of instances) {
    const members = await memberActivityIds(row.id);
    out.push({
      uuid: row.uuid,
      name: row.name,
      origin_at: row.origin_at,
      member_uuids: members.map((m) => m.uuid),
      updated_at: row.updated_at,
      deleted_at: row.deleted_at,
    });
  }
  return out;
}

async function applyCategoryParentLinks(
  rows: ExportCategory[],
): Promise<void> {
  for (let pass = 0; pass < 3; pass++) {
    for (const row of rows) {
      if (!row.parent_uuid) continue;
      const child = await getCategoryByUuid(row.uuid);
      const parent = await getCategoryByUuid(row.parent_uuid);
      if (!child || !parent) continue;
      if (parent.id === child.id) continue;
      if (child.parent_id === parent.id) continue;
      try {
        await setCategoryParentId(child.id, parent.id);
      } catch {
        // Depth/missing parent: leave as-is.
      }
    }
  }
}

async function activityPayload(
  row: ExportActivity,
): Promise<UpsertActivityInput> {
  return {
    uuid: row.uuid,
    topic: row.topic,
    colour: row.colour,
    start_at: row.start_at,
    end_at: row.end_at,
    note: row.note,
    category_ids: await resolveCategoryIds(
      row.category_uuids,
      `activity ${row.uuid}`,
    ),
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  };
}

async function mergeActivity(
  row: ExportActivity,
  stats: ImportStats,
): Promise<void> {
  const local = await getActivityByUuid(row.uuid);
  if (!local) {
    await insertActivityFromExport(await activityPayload(row));
    stats.activitiesInserted += 1;
    return;
  }
  if (isNewerTimestamp(row.updated_at, local.updated_at)) {
    await replaceActivityByUuid(await activityPayload(row));
    stats.activitiesUpdated += 1;
    return;
  }
  stats.activitiesSkipped += 1;
}

async function mergeCategory(
  row: ExportCategory,
  stats: ImportStats,
): Promise<void> {
  const local = await getCategoryByUuid(row.uuid);
  const payload = {
    uuid: row.uuid,
    name: row.name,
    colour: row.colour,
    parent_id: null as number | null,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  };
  if (!local) {
    await insertCategory(payload);
    stats.categoriesInserted += 1;
    return;
  }
  if (isNewerTimestamp(row.updated_at, local.updated_at)) {
    await replaceCategoryByUuid(payload);
    stats.categoriesUpdated += 1;
    return;
  }
  stats.categoriesSkipped += 1;
}

async function templatePayload(row: ExportTemplate): Promise<{
  uuid: string;
  colour: string;
  topic: string;
  note: string | null;
  category_ids: number[];
  updated_at: string;
  deleted_at: string | null;
}> {
  return {
    uuid: row.uuid,
    colour: row.colour,
    topic: row.topic,
    note: row.note,
    category_ids: await resolveCategoryIds(
      row.category_uuids,
      `template ${row.uuid}`,
    ),
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  };
}

async function mergeTemplate(
  row: ExportTemplate,
  stats: ImportStats,
): Promise<void> {
  const payload = await templatePayload(row);
  const local = await getTemplateByUuid(row.uuid);
  if (!local) {
    await insertTemplate(payload);
    stats.templatesInserted += 1;
    return;
  }
  if (isNewerTimestamp(row.updated_at, local.updated_at)) {
    await replaceTemplateByUuid(payload);
    stats.templatesUpdated += 1;
    return;
  }
  stats.templatesSkipped += 1;
}

async function groupPayload(row: ExportGroup): Promise<UpsertGroupInput> {
  const members: UpsertGroupInput["members"] = [];
  for (const m of row.members) {
    members.push({
      uuid: m.uuid,
      topic: m.topic,
      colour: m.colour,
      note: m.note,
      category_ids: await resolveCategoryIds(
        m.category_uuids,
        `group ${row.uuid} member ${m.uuid}`,
      ),
      offset_min: m.offset_min,
      duration_min: m.duration_min,
    });
  }
  return {
    uuid: row.uuid,
    name: row.name,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    members,
  };
}

async function mergeGroup(
  row: ExportGroup,
  stats: ImportStats,
): Promise<void> {
  const payload = await groupPayload(row);
  const local = await getGroupByUuid(row.uuid);
  if (!local) {
    await insertGroupFromExport(payload);
    stats.groupsInserted += 1;
    return;
  }
  if (isNewerTimestamp(row.updated_at, local.updated_at)) {
    await replaceGroupByUuid(payload);
    stats.groupsUpdated += 1;
    return;
  }
  stats.groupsSkipped += 1;
}

async function resolvePlanActivityIds(
  memberUuids: string[],
): Promise<number[]> {
  const ids: number[] = [];
  for (const uuid of memberUuids) {
    const ao = await getActivityByUuid(uuid);
    if (!ao) {
      throw new Error(`Plan member missing after import: ${uuid}`);
    }
    ids.push(ao.id);
  }
  return ids;
}

async function insertPlanFromBundle(row: ExportPlanInstance): Promise<void> {
  const activityIds = row.deleted_at
    ? []
    : await resolvePlanActivityIds(row.member_uuids);
  await insertPlanInstanceFromExport({
    uuid: row.uuid,
    name: row.name,
    origin_at: row.origin_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    activityIds,
  });
}

async function mergePlan(
  row: ExportPlanInstance,
  stats: ImportStats,
): Promise<void> {
  const local = await getPlanInstanceByUuid(row.uuid);
  if (!local) {
    await insertPlanFromBundle(row);
    stats.plansInserted += 1;
    return;
  }
  if (isNewerTimestamp(row.updated_at, local.updated_at)) {
    const activityIds = row.deleted_at
      ? []
      : await resolvePlanActivityIds(row.member_uuids);
    await replacePlanInstanceByUuid({
      uuid: row.uuid,
      name: row.name,
      origin_at: row.origin_at,
      updated_at: row.updated_at,
      deleted_at: row.deleted_at,
      activityIds,
    });
    stats.plansUpdated += 1;
    return;
  }
  stats.plansSkipped += 1;
}

/** Apply bundle: merge (LWW by updated_at) or replace (wipe entities, keep settings). */
export async function applyImportBundle(
  bundle: ExportBundle,
  mode: ImportMode,
): Promise<ImportStats> {
  const stats = emptyStats();

  if (mode === "replace") {
    await wipePlanInstances();
    // FK-safe order: activities + templates before categories.
    await wipeActivities();
    await wipeTemplates();
    await wipeGroups();
    await wipeCategories();

    for (const row of bundle.categories) {
      await insertCategory({
        uuid: row.uuid,
        name: row.name,
        colour: row.colour,
        parent_id: null,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
      });
      stats.categoriesInserted += 1;
    }
    await applyCategoryParentLinks(bundle.categories);
    for (let i = 0; i < bundle.templates.length; i++) {
      const payload = await templatePayload(bundle.templates[i]);
      await insertTemplate({ ...payload, sort_order: i + 1 });
      stats.templatesInserted += 1;
    }
    for (let i = 0; i < bundle.group_templates.length; i++) {
      const payload = await groupPayload(bundle.group_templates[i]);
      await insertGroupFromExport({ ...payload, sort_order: i + 1 });
      stats.groupsInserted += 1;
    }
    for (const row of bundle.activities) {
      await insertActivityFromExport(await activityPayload(row));
      stats.activitiesInserted += 1;
    }
    for (const row of bundle.plan_instances) {
      await insertPlanFromBundle(row);
      stats.plansInserted += 1;
    }
    return stats;
  }

  // Categories first so future linkage can resolve; templates next; activities last.
  for (const row of bundle.categories) {
    await mergeCategory(row, stats);
  }
  await applyCategoryParentLinks(bundle.categories);
  for (const row of bundle.templates) {
    await mergeTemplate(row, stats);
  }
  for (const row of bundle.group_templates) {
    await mergeGroup(row, stats);
  }
  for (const row of bundle.activities) {
    await mergeActivity(row, stats);
  }
  for (const row of bundle.plan_instances) {
    await mergePlan(row, stats);
  }
  return stats;
}

export { defaultExportFilename, parseExportBundle, stringifyExportBundle };

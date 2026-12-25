import {
  insertActivityStatements,
  listAllActivities,
  replaceActivityStatements,
  WIPE_ACTIVITIES,
} from "../db/activities";
import {
  insertCategoryStatement,
  listAllCategories,
  replaceCategoryStatement,
  WIPE_CATEGORIES,
} from "../db/categories";
import {
  insertTemplateStatements,
  listAllTemplates,
  replaceTemplateStatements,
  WIPE_TEMPLATES,
} from "../db/templates";
import {
  insertGroupStatements,
  listAllGroups,
  listAllLiveMembers,
  replaceGroupStatements,
  WIPE_GROUPS,
} from "../db/groups";
import {
  listAllPlanInstances,
  insertPlanStatements,
  listAllPlanMemberUuids,
  replacePlanStatements,
  WIPE_PLAN_INSTANCES,
  type PlanInstance,
} from "../db/planInstances";
import { backupDb, runBatch, type Statement } from "../db/batch";
import { fitMemberSpan } from "../timeline/group";
import {
  buildCategoryTree,
  flattenTree,
  MAX_CATEGORY_DEPTH,
} from "../categories/nest";
import type {
  ActivityObject,
  Category,
  GroupTemplate,
  Template,
} from "../models/types";
import { EXPORT_FORMAT_VERSION, isNewerTimestamp } from "./bundle";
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

/** Tag ids → uuids, keeping pick order. */
function categoryUuidsOf(ids: number[], uuidOf: Map<number, string>): string[] {
  return ids
    .map((id) => uuidOf.get(id))
    .filter((u): u is string => u != null);
}

type CategoryNode = Pick<ExportCategory, "uuid" | "name" | "parent_uuid" | "deleted_at">;

function parentUuid(c: Category, uuidOf: Map<number, string>): string | null {
  if (c.parent_id == null) return null;
  const parent = uuidOf.get(c.parent_id);
  if (parent == null) throw new Error(`Category "${c.name}" has no matching parent`);
  return parent;
}

function categoryNode(c: Category, uuidOf: Map<number, string>): CategoryNode {
  return {
    uuid: c.uuid,
    name: c.name,
    parent_uuid: parentUuid(c, uuidOf),
    deleted_at: c.deleted_at,
  };
}

/** A surviving branch starts at the first live category below a deletion. */
function lostParent(node: CategoryNode, nodes: Map<string, CategoryNode>): boolean {
  return node.deleted_at == null && node.parent_uuid != null && nodes.get(node.parent_uuid)?.deleted_at != null;
}

function categoryPathIssue(node: CategoryNode, nodes: Map<string, CategoryNode>): string | null {
  const path = new Set([node.uuid]);
  let current = node;
  let aboveRoot = false;
  while (current.parent_uuid != null) {
    if (path.has(current.parent_uuid)) return "become its own ancestor";
    // Stop counting levels at the live root, but still check the original links for loops.
    aboveRoot ||= lostParent(current, nodes);
    if (!aboveRoot && path.size > MAX_CATEGORY_DEPTH) return "nest deeper than grandchild";
    const ancestor = nodes.get(current.parent_uuid);
    if (!ancestor) throw new Error(`Invalid bundle: category "${node.name}" has no matching parent`);
    path.add(ancestor.uuid);
    current = ancestor;
  }
  return null;
}

/**
 * Moves can leave a deletion too deep, and two valid files can merge into a loop of deletions.
 * Check every original path before detaching obsolete parents and surviving branches.
 */
function obsoleteParentLinks(nodes: Map<string, CategoryNode>): Set<string> {
  const detach = new Set<string>();
  for (const node of nodes.values()) {
    const issue = categoryPathIssue(node, nodes);
    if (issue && node.deleted_at == null) {
      throw new Error(`Invalid bundle: category "${node.name}" would ${issue}`);
    }
    if (issue || lostParent(node, nodes)) detach.add(node.uuid);
  }
  return detach;
}

function exportCategories(rows: Category[], uuidOf: Map<number, string>): ExportCategory[] {
  const detach = obsoleteParentLinks(byUuid(rows.map((c) => categoryNode(c, uuidOf))));
  // A tree walk starts at the roots, so disconnect old loops before ordering the file.
  const categories = rows.map((c) => detach.has(c.uuid) ? { ...c, parent_id: null } : c);
  return flattenTree(buildCategoryTree(categories)).map(({ category: c }) => ({
    uuid: c.uuid,
    name: c.name,
    colour: c.colour,
    parent_uuid: parentUuid(c, uuidOf),
    updated_at: c.updated_at,
    deleted_at: c.deleted_at,
  }));
}

function exportGroupRow(
  group: Awaited<ReturnType<typeof listAllGroups>>[number],
  members: Awaited<ReturnType<typeof listAllLiveMembers>>,
  uuidOf: Map<number, string>,
): ExportGroup {
  return {
    uuid: group.uuid,
    name: group.name,
    members: members
      .filter((m) => m.group_id === group.id)
      .map((m) => ({
        uuid: m.uuid,
        colour: m.colour,
        topic: m.topic,
        note: m.note,
        category_uuids: categoryUuidsOf(m.category_ids, uuidOf),
        offset_min: m.offset_min,
        duration_min: m.duration_min,
        start_col: m.start_col,
        end_col: m.end_col,
        turn_min: m.turn_min,
        start_slot: m.start_slot,
        end_slot: m.end_slot,
      })),
    updated_at: group.updated_at,
    deleted_at: group.deleted_at,
  };
}

export async function buildExportBundle(onLimitedMember?: () => void): Promise<ExportBundle> {
  const [activities, categories, templates, groups, members, plans] = await Promise.all([
    listAllActivities(),
    listAllCategories(),
    listAllTemplates(),
    listAllGroups(),
    listAllLiveMembers(),
    exportPlanInstances(),
  ]);
  const uuidOf = new Map(categories.map((c) => [c.id, c.uuid]));
  // Older versions could extend a Dot past Day 7. Limit only the copy read for the file.
  for (const m of members) {
    const span = fitMemberSpan(m.offset_min, m.duration_min);
    if (span.offset_min === m.offset_min && span.duration_min === m.duration_min) continue;
    Object.assign(m, span);
    onLimitedMember?.();
  }

  return {
    format_version: EXPORT_FORMAT_VERSION,
    exported_at: new Date().toISOString(),
    activities: activities.map(
      (a): ExportActivity => ({
        uuid: a.uuid,
        topic: a.topic,
        colour: a.colour,
        start_at: a.start_at,
        end_at: a.end_at,
        note: a.note,
        start_col: a.start_col,
        end_col: a.end_col,
        turn_min: a.turn_min,
        start_slot: a.start_slot,
        end_slot: a.end_slot,
        category_uuids: categoryUuidsOf(a.category_ids, uuidOf),
        updated_at: a.updated_at,
        deleted_at: a.deleted_at,
      }),
    ),
    categories: exportCategories(categories, uuidOf),
    templates: templates.map(
      (t): ExportTemplate => ({
        duration_min: t.duration_min ?? null,
        uuid: t.uuid,
        colour: t.colour,
        topic: t.topic,
        note: t.note,
        category_uuids: categoryUuidsOf(t.category_ids, uuidOf),
        updated_at: t.updated_at,
        deleted_at: t.deleted_at,
      }),
    ),
    group_templates: groups.map((g) => exportGroupRow(g, members, uuidOf)),
    plan_instances: plans,
  };
}

async function exportPlanInstances(): Promise<ExportPlanInstance[]> {
  const [instances, links] = await Promise.all([
    listAllPlanInstances(),
    listAllPlanMemberUuids(),
  ]);
  return instances.map((row) => ({
    uuid: row.uuid,
    name: row.name,
    origin_at: row.origin_at,
    member_uuids: links
      .filter((l) => l.instance_id === row.id)
      .map((l) => l.uuid),
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  }));
}

// ── Import: read the DB once, decide every row, then write in one transaction ──

type Decision = "insert" | "replace" | "skip";
type StatKind = "activities" | "categories" | "templates" | "groups" | "plans";
const STAT_SUFFIX = { insert: "Inserted", replace: "Updated", skip: "Skipped" } as const;

/** Last-write-wins against the row already in the DB. */
function decide(
  updatedAt: string,
  local: { updated_at: string } | undefined,
): Decision {
  if (!local) return "insert";
  return isNewerTimestamp(updatedAt, local.updated_at) ? "replace" : "skip";
}

function count(stats: ImportStats, kind: StatKind, decision: Decision): void {
  stats[`${kind}${STAT_SUFFIX[decision]}`] += 1;
}

/** What the DB holds before the import (empty for a replace import). */
interface LocalState {
  categories: Category[];
  templates: Map<string, Template>;
  groups: Map<string, GroupTemplate>;
  activities: Map<string, ActivityObject>;
  plans: Map<string, PlanInstance>;
}

function byUuid<T extends { uuid: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((r) => [r.uuid, r]));
}

async function readLocalState(): Promise<LocalState> {
  const [categories, templates, groups, activities, plans] = await Promise.all([
    listAllCategories(),
    listAllTemplates(),
    listAllGroups(),
    listAllActivities(),
    listAllPlanInstances(),
  ]);
  return {
    categories,
    templates: byUuid(templates),
    groups: byUuid(groups),
    activities: byUuid(activities),
    plans: byUuid(plans),
  };
}

function emptyLocalState(): LocalState {
  return {
    categories: [],
    templates: new Map(),
    groups: new Map(),
    activities: new Map(),
    plans: new Map(),
  };
}

/** Highest list position among live rows (new rows append after it). */
function lastSortOrder(
  rows: Iterable<{ sort_order: number | null; deleted_at: string | null }>,
): number {
  let last = 0;
  for (const r of rows) {
    if (!r.deleted_at) last = Math.max(last, r.sort_order ?? 0);
  }
  return last;
}

/** Next position under each parent (uuid; null = root), after the live local children. */
function siblingPositions(
  local: Category[],
  parentOf: (c: Category) => string | null,
): (parent: string | null) => number {
  const last = new Map<string | null, number>();
  for (const c of local) {
    if (c.deleted_at) continue;
    const parent = parentOf(c);
    last.set(parent, Math.max(last.get(parent) ?? 0, c.sort_order ?? 0));
  }
  return (parent) => {
    const next = (last.get(parent) ?? 0) + 1;
    last.set(parent, next);
    return next;
  };
}

/**
 * Categories (parent-first, from the parser). A winning row brings its parent; the
 * merged tree is checked before anything is written. Returns the writes and the
 * uuids that end up deleted (tags pointing at them are skipped).
 */
function planCategories(
  rows: ExportCategory[],
  local: Category[],
  stats: ImportStats,
): { statements: Statement[]; deleted: Set<string> } {
  const uuidById = new Map(local.map((c) => [c.id, c.uuid]));
  const localByUuid = byUuid(local);
  const merged = byUuid(local.map((c) => categoryNode(c, uuidById)));
  const winners: { row: ExportCategory; before: Category | undefined }[] = [];
  for (const row of rows) {
    const before = localByUuid.get(row.uuid);
    const decision = decide(row.updated_at, before);
    count(stats, "categories", decision);
    if (decision === "skip") continue;
    winners.push({ row, before });
    merged.set(row.uuid, row);
  }
  const detach = obsoleteParentLinks(merged);
  const parentOf = (c: Category) => {
    const before = categoryNode(c, uuidById);
    return lostParent(before, merged) ? null : before.parent_uuid;
  };
  const nextPosition = siblingPositions(local, parentOf);
  const statements = winners.map(({ row, before }) => {
    const parent = detach.has(row.uuid) ? null : row.parent_uuid;
    const stays = before !== undefined && parentOf(before) === parent;
    const sort_order =
      stays && before.sort_order != null
        ? before.sort_order
        : nextPosition(parent);
    const input = {
      uuid: row.uuid,
      name: row.name,
      colour: row.colour,
      parent,
      sort_order,
      updated_at: row.updated_at,
      deleted_at: row.deleted_at,
    };
    return before === undefined ? insertCategoryStatement(input) : replaceCategoryStatement(input);
  });
  const deleted = new Set(
    [...merged].filter(([, node]) => node.deleted_at != null).map(([uuid]) => uuid),
  );
  return { statements, deleted };
}

type LiveTags = (uuids: string[]) => string[];

/** Decide each row against the DB (last-write-wins), count it, and write the winners. */
function planRows<R extends { uuid: string; updated_at: string }>(
  rows: R[],
  local: Map<string, { updated_at: string }>,
  kind: StatKind,
  stats: ImportStats,
  write: { insert: (row: R) => Statement[]; replace: (row: R) => Statement[] },
): Statement[] {
  return rows.flatMap((row) => {
    const decision = decide(row.updated_at, local.get(row.uuid));
    count(stats, kind, decision);
    if (decision === "skip") return [];
    return decision === "replace" ? write.replace(row) : write.insert(row);
  });
}

/** New list rows (templates, groups) append after the live local rows, in file order. */
function appendPositions(
  local: Map<string, { sort_order: number | null; deleted_at: string | null }>,
): () => number {
  let last = lastSortOrder(local.values());
  return () => {
    last += 1;
    return last;
  };
}

/** Every write the import makes, keyed by uuid so rows can refer to rows written before them. */
function planImport(
  bundle: ExportBundle,
  local: LocalState,
  stats: ImportStats,
): Statement[] {
  const categories = planCategories(bundle.categories, local.categories, stats);
  const liveTags: LiveTags = (uuids) =>
    uuids.filter((u) => !categories.deleted.has(u));
  const nextTemplate = appendPositions(local.templates);
  const nextGroup = appendPositions(local.groups);

  const templateInput = (row: ExportBundle["templates"][number]) => ({
    duration_min: row.duration_min,
    uuid: row.uuid,
    colour: row.colour,
    topic: row.topic,
    note: row.note,
    category_ids: liveTags(row.category_uuids),
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  });
  const groupInput = (row: ExportBundle["group_templates"][number]) => ({
    uuid: row.uuid,
    name: row.name,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    members: row.members.map((m) => ({
      uuid: m.uuid,
      topic: m.topic,
      colour: m.colour,
      note: m.note,
      category_ids: liveTags(m.category_uuids),
      offset_min: m.offset_min,
      duration_min: m.duration_min,
      start_col: m.start_col,
      end_col: m.end_col,
      turn_min: m.turn_min,
      start_slot: m.start_slot,
      end_slot: m.end_slot,
    })),
  });
  const activityInput = (row: ExportBundle["activities"][number]) => ({
    uuid: row.uuid,
    topic: row.topic,
    colour: row.colour,
    start_at: row.start_at,
    end_at: row.end_at,
    note: row.note,
    start_col: row.start_col,
    end_col: row.end_col,
    turn_min: row.turn_min,
    start_slot: row.start_slot,
    end_slot: row.end_slot,
    category_ids: liveTags(row.category_uuids),
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
  });
  const planInput = (row: ExportBundle["plan_instances"][number]) => ({
    uuid: row.uuid,
    name: row.name,
    origin_at: row.origin_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    members: row.member_uuids,
  });

  return [
    ...categories.statements,
    ...planRows(bundle.templates, local.templates, "templates", stats, {
      insert: (row) => insertTemplateStatements(templateInput(row), nextTemplate()),
      replace: (row) => replaceTemplateStatements(templateInput(row)),
    }),
    ...planRows(bundle.group_templates, local.groups, "groups", stats, {
      insert: (row) => insertGroupStatements(groupInput(row), nextGroup()),
      replace: (row) => replaceGroupStatements(groupInput(row)),
    }),
    ...planRows(bundle.activities, local.activities, "activities", stats, {
      insert: (row) => insertActivityStatements(activityInput(row)),
      replace: (row) => replaceActivityStatements(activityInput(row)),
    }),
    ...planRows(bundle.plan_instances, local.plans, "plans", stats, {
      insert: (row) => insertPlanStatements(planInput(row)),
      replace: (row) => replacePlanStatements(planInput(row)),
    }),
  ];
}

/** Replace import wipes every entity (settings stay); FK-safe order. */
const WIPE_ALL: Statement[] = [
  ...WIPE_PLAN_INSTANCES,
  ...WIPE_ACTIVITIES,
  ...WIPE_TEMPLATES,
  ...WIPE_GROUPS,
  ...WIPE_CATEGORIES,
];

/**
 * Apply a bundle: merge (last-write-wins by updated_at), or replace (wipe, then the
 * same merge into the empty DB). Every write is planned first, the DB is backed up,
 * then all writes run in one transaction: on any failure the DB stays as it was.
 */
export async function applyImportBundle(
  bundle: ExportBundle,
  mode: ImportMode,
): Promise<ImportStats> {
  const stats = emptyStats();
  const local = mode === "replace" ? emptyLocalState() : await readLocalState();
  const writes = planImport(bundle, local, stats);
  await backupDb();
  await runBatch(mode === "replace" ? [...WIPE_ALL, ...writes] : writes);
  return stats;
}

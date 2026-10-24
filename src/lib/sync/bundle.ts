import type {
  ExportActivity,
  ExportBundle,
  ExportCategory,
  ExportGroup,
  ExportGroupMember,
  ExportPlanInstance,
  ExportTemplate,
} from "./types";
import { assertAoEndAt, assertAoStartAt, isUtcIsoInstant } from "../timeline/doing";
import { GROUP_MAX_ABS_MIN } from "../timeline/group";
import { MAX_CATEGORY_DEPTH } from "../categories/nest";

const SUPPORTED_VERSION = 3;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown, field: string): string {
  if (typeof v !== "string") {
    throw new Error(`Invalid bundle: ${field} must be a string`);
  }
  return v;
}

function asStringOrNull(v: unknown, field: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") {
    throw new Error(`Invalid bundle: ${field} must be a string or null`);
  }
  return v;
}

/** updated_at / exported_at: a UTC instant, so last-write-wins compares times (CQ-3.10). */
function asUtcInstant(v: unknown, field: string): string {
  if (typeof v !== "string" || !isUtcIsoInstant(v)) {
    throw new Error(`Invalid bundle: ${field} must be a UTC instant`);
  }
  return v;
}

function asUtcInstantOrNull(v: unknown, field: string): string | null {
  if (v === null) return null;
  if (typeof v !== "string" || !isUtcIsoInstant(v)) {
    throw new Error(`Invalid bundle: ${field} must be a UTC instant or null`);
  }
  return v;
}

/** Every record has exactly its keys: none missing, none unknown. */
function assertExactKeys(
  raw: Record<string, unknown>,
  keys: readonly string[],
  field: string,
): void {
  for (const key of Object.keys(raw)) {
    if (!keys.includes(key)) {
      throw new Error(`Invalid bundle: ${field} has unknown field ${key}`);
    }
  }
  for (const key of keys) {
    if (!(key in raw)) {
      throw new Error(`Invalid bundle: ${field}.${key} is required`);
    }
  }
}

const ACTIVITY_KEYS = [
  "uuid",
  "topic",
  "colour",
  "start_at",
  "end_at",
  "note",
  "category_uuids",
  "updated_at",
  "deleted_at",
] as const;

function parseActivity(raw: unknown, index: number): ExportActivity {
  const field = `activities[${index}]`;
  if (!isRecord(raw)) {
    throw new Error(`Invalid bundle: ${field} must be an object`);
  }
  assertExactKeys(raw, ACTIVITY_KEYS, field);
  const start_at = asString(raw.start_at, `${field}.start_at`);
  const end_at = asString(raw.end_at, `${field}.end_at`);
  assertAoStartAt(start_at, `${field}.start_at`);
  assertAoEndAt(end_at, `${field}.end_at`);
  return {
    uuid: asString(raw.uuid, `${field}.uuid`),
    topic: asString(raw.topic, `${field}.topic`),
    colour: asStringOrNull(raw.colour, `${field}.colour`),
    start_at,
    end_at,
    note: asStringOrNull(raw.note, `${field}.note`),
    category_uuids: asStringArray(raw.category_uuids, `${field}.category_uuids`),
    updated_at: asUtcInstant(raw.updated_at, `${field}.updated_at`),
    deleted_at: asUtcInstantOrNull(raw.deleted_at, `${field}.deleted_at`),
  };
}

const CATEGORY_KEYS = [
  "uuid",
  "name",
  "colour",
  "parent_uuid",
  "updated_at",
  "deleted_at",
] as const;

function parseCategory(raw: unknown, index: number): ExportCategory {
  const field = `categories[${index}]`;
  if (!isRecord(raw)) {
    throw new Error(`Invalid bundle: ${field} must be an object`);
  }
  assertExactKeys(raw, CATEGORY_KEYS, field);
  return {
    uuid: asString(raw.uuid, `${field}.uuid`),
    name: asString(raw.name, `${field}.name`),
    colour: asStringOrNull(raw.colour, `${field}.colour`),
    parent_uuid: asStringOrNull(raw.parent_uuid, `${field}.parent_uuid`),
    updated_at: asUtcInstant(raw.updated_at, `${field}.updated_at`),
    deleted_at: asUtcInstantOrNull(raw.deleted_at, `${field}.deleted_at`),
  };
}

const TEMPLATE_KEYS = [
  "uuid",
  "colour",
  "topic",
  "note",
  "category_uuids",
  "updated_at",
  "deleted_at",
] as const;

function asStringArray(v: unknown, field: string): string[] {
  if (!Array.isArray(v)) {
    throw new Error(`Invalid bundle: ${field} must be an array`);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  v.forEach((item, i) => {
    if (typeof item !== "string" || !item.trim()) {
      throw new Error(`Invalid bundle: ${field}[${i}] must be a non-empty string`);
    }
    if (seen.has(item)) return;
    seen.add(item);
    out.push(item);
  });
  return out;
}

function parseTemplate(raw: unknown, index: number): ExportTemplate {
  if (!isRecord(raw)) {
    throw new Error(`Invalid bundle: templates[${index}] must be an object`);
  }
  assertExactKeys(raw, TEMPLATE_KEYS, `templates[${index}]`);
  const topic = asString(raw.topic, `templates[${index}].topic`);
  if (!topic.trim()) {
    throw new Error(
      `Invalid bundle: templates[${index}].topic must be a non-empty string`,
    );
  }
  const colour = asString(raw.colour, `templates[${index}].colour`);
  if (!colour.trim()) {
    throw new Error(
      `Invalid bundle: templates[${index}].colour must be a non-empty string`,
    );
  }
  return {
    uuid: asString(raw.uuid, `templates[${index}].uuid`),
    colour,
    topic,
    note: asStringOrNull(raw.note, `templates[${index}].note`),
    category_uuids: asStringArray(
      raw.category_uuids,
      `templates[${index}].category_uuids`,
    ),
    updated_at: asUtcInstant(raw.updated_at, `templates[${index}].updated_at`),
    deleted_at: asUtcInstantOrNull(
      raw.deleted_at,
      `templates[${index}].deleted_at`,
    ),
  };
}

const GROUP_KEYS = [
  "uuid",
  "name",
  "members",
  "updated_at",
  "deleted_at",
] as const;

const GROUP_MEMBER_KEYS = [
  "uuid",
  "colour",
  "topic",
  "note",
  "category_uuids",
  "offset_min",
  "duration_min",
] as const;

function asFiniteNumber(v: unknown, field: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new Error(`Invalid bundle: ${field} must be a number`);
  }
  return v;
}

function parseGroupMember(
  raw: unknown,
  groupIndex: number,
  memberIndex: number,
): ExportGroupMember {
  const field = `group_templates[${groupIndex}].members[${memberIndex}]`;
  if (!isRecord(raw)) {
    throw new Error(`Invalid bundle: ${field} must be an object`);
  }
  assertExactKeys(raw, GROUP_MEMBER_KEYS, field);
  const topic = asString(raw.topic, `${field}.topic`);
  if (!topic.trim()) {
    throw new Error(`Invalid bundle: ${field}.topic must be a non-empty string`);
  }
  const colour = asString(raw.colour, `${field}.colour`);
  if (!colour.trim()) {
    throw new Error(
      `Invalid bundle: ${field}.colour must be a non-empty string`,
    );
  }
  const offset_min = asFiniteNumber(raw.offset_min, `${field}.offset_min`);
  const duration_min = asFiniteNumber(raw.duration_min, `${field}.duration_min`);
  if (offset_min < 0 || duration_min < 0) {
    throw new Error(
      `Invalid bundle: ${field} offset_min and duration_min must be >= 0`,
    );
  }
  if (offset_min + duration_min > GROUP_MAX_ABS_MIN) {
    throw new Error(
      `Invalid bundle: ${field} offset + duration is outside 0…168h`,
    );
  }
  return {
    uuid: asString(raw.uuid, `${field}.uuid`),
    colour,
    topic,
    note: asStringOrNull(raw.note, `${field}.note`),
    category_uuids: asStringArray(raw.category_uuids, `${field}.category_uuids`),
    offset_min,
    duration_min,
  };
}

function parseGroup(raw: unknown, index: number): ExportGroup {
  if (!isRecord(raw)) {
    throw new Error(`Invalid bundle: group_templates[${index}] must be an object`);
  }
  assertExactKeys(raw, GROUP_KEYS, `group_templates[${index}]`);
  const name = asString(raw.name, `group_templates[${index}].name`);
  if (!name.trim()) {
    throw new Error(
      `Invalid bundle: group_templates[${index}].name must be a non-empty string`,
    );
  }
  if (!Array.isArray(raw.members)) {
    throw new Error(
      `Invalid bundle: group_templates[${index}].members must be an array`,
    );
  }
  return {
    uuid: asString(raw.uuid, `group_templates[${index}].uuid`),
    name,
    members: raw.members.map((m, i) => parseGroupMember(m, index, i)),
    updated_at: asUtcInstant(raw.updated_at, `group_templates[${index}].updated_at`),
    deleted_at: asUtcInstantOrNull(
      raw.deleted_at,
      `group_templates[${index}].deleted_at`,
    ),
  };
}

/**
 * Parent-first order (a stable sort by depth, so siblings keep file order). Rejects a
 * parent that isn't in the bundle, a loop, and nesting deeper than grandchild.
 */
function sortCategoriesParentFirst(categories: ExportCategory[]): ExportCategory[] {
  const index = new Map(categories.map((c, i) => [c.uuid, i]));
  const depths = new Map<string, number>();
  const depthOf = (i: number, trail: Set<number>): number => {
    const row = categories[i];
    const known = depths.get(row.uuid);
    if (known !== undefined) return known;
    if (trail.has(i)) {
      throw new Error(`Invalid bundle: categories[${i}] is its own ancestor`);
    }
    let depth = 0;
    if (row.parent_uuid != null) {
      const parent = index.get(row.parent_uuid);
      if (parent === undefined) {
        throw new Error(
          `Invalid bundle: categories[${i}].parent_uuid does not match any category`,
        );
      }
      depth = depthOf(parent, trail.add(i)) + 1;
    }
    depths.set(row.uuid, depth);
    return depth;
  };
  categories.forEach((row, i) => {
    if (depthOf(i, new Set()) > MAX_CATEGORY_DEPTH) {
      throw new Error(
        `Invalid bundle: categories[${i}] ("${row.name}") nests deeper than grandchild`,
      );
    }
  });
  return [...categories].sort(
    (a, b) => (depths.get(a.uuid) ?? 0) - (depths.get(b.uuid) ?? 0),
  );
}

/** Every tag uuid on `rows` names a category in the bundle. */
function assertCategoryUuids(
  rows: { category_uuids: string[] }[],
  field: string,
  categoryUuids: Set<string>,
): void {
  rows.forEach((row, index) => {
    row.category_uuids.forEach((u, j) => {
      if (!categoryUuids.has(u)) {
        throw new Error(
          `Invalid bundle: ${field}[${index}].category_uuids[${j}] does not match any category`,
        );
      }
    });
  });
}

const PLAN_KEYS = [
  "uuid",
  "name",
  "origin_at",
  "member_uuids",
  "updated_at",
  "deleted_at",
] as const;

function parsePlanInstance(raw: unknown, index: number): ExportPlanInstance {
  const field = `plan_instances[${index}]`;
  if (!isRecord(raw)) {
    throw new Error(`Invalid bundle: ${field} must be an object`);
  }
  assertExactKeys(raw, PLAN_KEYS, field);
  const name = asString(raw.name, `${field}.name`);
  if (!name.trim()) {
    throw new Error(`Invalid bundle: ${field}.name must be a non-empty string`);
  }
  const origin_at = asString(raw.origin_at, `${field}.origin_at`);
  if (!isUtcIsoInstant(origin_at)) {
    throw new Error(`Invalid bundle: ${field}.origin_at must be a UTC instant`);
  }
  const member_uuids = asStringArray(raw.member_uuids, `${field}.member_uuids`);
  return {
    uuid: asString(raw.uuid, `${field}.uuid`),
    name,
    origin_at,
    member_uuids,
    updated_at: asUtcInstant(raw.updated_at, `${field}.updated_at`),
    deleted_at: asUtcInstantOrNull(raw.deleted_at, `${field}.deleted_at`),
  };
}

function assertPlanMembers(
  plans: ExportPlanInstance[],
  activities: { uuid: string }[],
): void {
  const uuids = new Set(activities.map((a) => a.uuid));
  plans.forEach((row, index) => {
    row.member_uuids.forEach((u, j) => {
      if (!uuids.has(u)) {
        throw new Error(
          `Invalid bundle: plan_instances[${index}].member_uuids[${j}] does not match any activity`,
        );
      }
    });
  });
}

/**
 * A uuid is a row's identity, unique per table: one record list may not repeat it. Names both
 * positions (`at` gives each row's path), so a broken file says where instead of failing in SQL.
 */
function assertUniqueUuids<R extends { uuid: string }>(rows: R[], at: (index: number) => string): void {
  const first = new Map<string, number>();
  rows.forEach((row, i) => {
    const prior = first.get(row.uuid);
    if (prior !== undefined) {
      throw new Error(`Invalid bundle: ${at(i)}.uuid duplicates ${at(prior)}`);
    }
    first.set(row.uuid, i);
  });
}

/** Group members share one table, so their uuids are unique across every group. */
function assertUniqueMemberUuids(groups: ExportGroup[]): void {
  const paths: string[] = [];
  const members = groups.flatMap((group, gi) =>
    group.members.map((m, mi) => {
      paths.push(`group_templates[${gi}].members[${mi}]`);
      return m;
    }),
  );
  assertUniqueUuids(members, (i) => paths[i]);
}

/** Parse and validate a format_version 3 export bundle (older versions are rejected). */
export function parseExportBundle(jsonText: string): ExportBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid JSON file");
  }
  if (!isRecord(parsed)) {
    throw new Error("Invalid bundle: root must be an object");
  }
  const version = parsed.format_version;
  if (version !== SUPPORTED_VERSION) {
    throw new Error(
      `Unsupported format_version: ${String(version)} (expected ${SUPPORTED_VERSION})`,
    );
  }
  if (!Array.isArray(parsed.activities)) {
    throw new Error("Invalid bundle: activities must be an array");
  }
  if (!Array.isArray(parsed.categories)) {
    throw new Error("Invalid bundle: categories must be an array");
  }
  if (!Array.isArray(parsed.templates)) {
    throw new Error("Invalid bundle: templates must be an array");
  }
  if (!Array.isArray(parsed.group_templates)) {
    throw new Error("Invalid bundle: group_templates must be an array");
  }
  if (!Array.isArray(parsed.plan_instances)) {
    throw new Error("Invalid bundle: plan_instances must be an array");
  }

  const parsedCategories = parsed.categories.map(parseCategory);
  assertUniqueUuids(parsedCategories, (i) => `categories[${i}]`);
  const categories = sortCategoriesParentFirst(parsedCategories);
  const categoryUuids = new Set(categories.map((c) => c.uuid));
  const templates = parsed.templates.map(parseTemplate);
  assertUniqueUuids(templates, (i) => `templates[${i}]`);
  const group_templates = parsed.group_templates.map(parseGroup);
  assertUniqueUuids(group_templates, (i) => `group_templates[${i}]`);
  assertUniqueMemberUuids(group_templates);
  assertCategoryUuids(templates, "templates", categoryUuids);
  group_templates.forEach((group, gi) =>
    assertCategoryUuids(group.members, `group_templates[${gi}].members`, categoryUuids),
  );
  const activities = parsed.activities.map(parseActivity);
  assertUniqueUuids(activities, (i) => `activities[${i}]`);
  assertCategoryUuids(activities, "activities", categoryUuids);
  const plan_instances = parsed.plan_instances.map(parsePlanInstance);
  assertUniqueUuids(plan_instances, (i) => `plan_instances[${i}]`);
  assertPlanMembers(plan_instances, activities);

  return {
    format_version: SUPPORTED_VERSION,
    exported_at: asUtcInstant(parsed.exported_at, "exported_at"),
    activities,
    categories,
    templates,
    group_templates,
    plan_instances,
  };
}

export function stringifyExportBundle(bundle: ExportBundle): string {
  return `${JSON.stringify(bundle, null, 2)}\n`;
}

/** True if incoming is strictly newer than local. Both are UTC instants (parser + app writes). */
export function isNewerTimestamp(incoming: string, local: string): boolean {
  return Date.parse(incoming) > Date.parse(local);
}

export function defaultExportFilename(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `timetrack-export-${y}${m}${d}.json`;
}

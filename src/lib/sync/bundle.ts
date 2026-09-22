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
import { GROUP_MAX_ABS_MIN } from "../timeline/groupSpan";

const SUPPORTED_VERSION = 2;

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

function parseActivity(raw: unknown, index: number): ExportActivity {
  if (!isRecord(raw)) {
    throw new Error(`Invalid bundle: activities[${index}] must be an object`);
  }
  const start_at = asString(raw.start_at, `activities[${index}].start_at`);
  const end_at = asString(raw.end_at, `activities[${index}].end_at`);
  assertAoStartAt(start_at, `activities[${index}].start_at`);
  assertAoEndAt(end_at, `activities[${index}].end_at`);
  return {
    uuid: asString(raw.uuid, `activities[${index}].uuid`),
    topic: asString(raw.topic, `activities[${index}].topic`),
    colour: asStringOrNull(raw.colour, `activities[${index}].colour`),
    start_at,
    end_at,
    note: asStringOrNull(raw.note, `activities[${index}].note`),
    updated_at: asString(raw.updated_at, `activities[${index}].updated_at`),
    deleted_at: asStringOrNull(
      raw.deleted_at,
      `activities[${index}].deleted_at`,
    ),
  };
}

function parseCategory(raw: unknown, index: number): ExportCategory {
  if (!isRecord(raw)) {
    throw new Error(`Invalid bundle: categories[${index}] must be an object`);
  }
  return {
    uuid: asString(raw.uuid, `categories[${index}].uuid`),
    name: asString(raw.name, `categories[${index}].name`),
    colour:
      raw.colour === undefined
        ? null
        : asStringOrNull(raw.colour, `categories[${index}].colour`),
    parent_uuid:
      raw.parent_uuid === undefined
        ? null
        : asStringOrNull(raw.parent_uuid, `categories[${index}].parent_uuid`),
    updated_at: asString(raw.updated_at, `categories[${index}].updated_at`),
    deleted_at: asStringOrNull(
      raw.deleted_at,
      `categories[${index}].deleted_at`,
    ),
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
  for (const key of Object.keys(raw)) {
    if (!(TEMPLATE_KEYS as readonly string[]).includes(key)) {
      throw new Error(
        `Invalid bundle: templates[${index}] has unknown field ${key}`,
      );
    }
  }
  for (const key of TEMPLATE_KEYS) {
    if (!(key in raw)) {
      throw new Error(
        `Invalid bundle: templates[${index}].${key} is required`,
      );
    }
  }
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
    updated_at: asString(raw.updated_at, `templates[${index}].updated_at`),
    deleted_at: asStringOrNull(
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
  for (const key of Object.keys(raw)) {
    if (!(GROUP_MEMBER_KEYS as readonly string[]).includes(key)) {
      throw new Error(`Invalid bundle: ${field} has unknown field ${key}`);
    }
  }
  for (const key of GROUP_MEMBER_KEYS) {
    if (!(key in raw)) {
      throw new Error(`Invalid bundle: ${field}.${key} is required`);
    }
  }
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
  for (const key of Object.keys(raw)) {
    if (!(GROUP_KEYS as readonly string[]).includes(key)) {
      throw new Error(
        `Invalid bundle: group_templates[${index}] has unknown field ${key}`,
      );
    }
  }
  for (const key of GROUP_KEYS) {
    if (!(key in raw)) {
      throw new Error(
        `Invalid bundle: group_templates[${index}].${key} is required`,
      );
    }
  }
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
    updated_at: asString(raw.updated_at, `group_templates[${index}].updated_at`),
    deleted_at: asStringOrNull(
      raw.deleted_at,
      `group_templates[${index}].deleted_at`,
    ),
  };
}

function assertGroupCategories(
  groups: ExportGroup[],
  categories: ExportCategory[],
): void {
  const uuids = new Set(categories.map((c) => c.uuid));
  groups.forEach((group, gi) => {
    group.members.forEach((m, mi) => {
      m.category_uuids.forEach((u, j) => {
        if (!uuids.has(u)) {
          throw new Error(
            `Invalid bundle: group_templates[${gi}].members[${mi}].category_uuids[${j}] does not match any category`,
          );
        }
      });
    });
  });
}

function assertTemplateCategories(
  templates: ExportTemplate[],
  categories: ExportCategory[],
): void {
  const uuids = new Set(categories.map((c) => c.uuid));
  templates.forEach((row, index) => {
    row.category_uuids.forEach((u, j) => {
      if (!uuids.has(u)) {
        throw new Error(
          `Invalid bundle: templates[${index}].category_uuids[${j}] does not match any category`,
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
  for (const key of Object.keys(raw)) {
    if (!(PLAN_KEYS as readonly string[]).includes(key)) {
      throw new Error(`Invalid bundle: ${field} has unknown field ${key}`);
    }
  }
  for (const key of PLAN_KEYS) {
    if (!(key in raw)) {
      throw new Error(`Invalid bundle: ${field}.${key} is required`);
    }
  }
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
    updated_at: asString(raw.updated_at, `${field}.updated_at`),
    deleted_at: asStringOrNull(raw.deleted_at, `${field}.deleted_at`),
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

/** Parse and validate a format_version 2 export bundle. */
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
  if (
    parsed.group_templates !== undefined &&
    !Array.isArray(parsed.group_templates)
  ) {
    throw new Error("Invalid bundle: group_templates must be an array");
  }

  if (
    parsed.plan_instances !== undefined &&
    !Array.isArray(parsed.plan_instances)
  ) {
    throw new Error("Invalid bundle: plan_instances must be an array");
  }

  const categories = parsed.categories.map(parseCategory);
  const templates = parsed.templates.map(parseTemplate);
  const group_templates =
    parsed.group_templates === undefined
      ? []
      : parsed.group_templates.map(parseGroup);
  assertTemplateCategories(templates, categories);
  assertGroupCategories(group_templates, categories);
  const activities = parsed.activities.map(parseActivity);
  const plan_instances =
    parsed.plan_instances === undefined
      ? []
      : parsed.plan_instances.map(parsePlanInstance);
  assertPlanMembers(plan_instances, activities);

  return {
    format_version: SUPPORTED_VERSION,
    exported_at: asString(parsed.exported_at, "exported_at"),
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

/** True if incoming timestamp is strictly newer than local. */
export function isNewerTimestamp(incoming: string, local: string): boolean {
  const a = Date.parse(incoming);
  const b = Date.parse(local);
  if (!Number.isNaN(a) && !Number.isNaN(b)) {
    return a > b;
  }
  return incoming > local;
}

export function defaultExportFilename(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `timetrack-export-${y}${m}${d}.json`;
}

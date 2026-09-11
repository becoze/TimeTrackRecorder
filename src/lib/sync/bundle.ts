import type {
  ExportActivity,
  ExportBundle,
  ExportCategory,
  ExportTemplate,
} from "./types";
import { assertAoEndAt, assertAoStartAt } from "../timeline/doing";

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

  const categories = parsed.categories.map(parseCategory);
  const templates = parsed.templates.map(parseTemplate);
  assertTemplateCategories(templates, categories);

  return {
    format_version: SUPPORTED_VERSION,
    exported_at: asString(parsed.exported_at, "exported_at"),
    activities: parsed.activities.map(parseActivity),
    categories,
    templates,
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

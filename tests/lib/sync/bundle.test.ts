// Bundle parser (V3.3 T31; format_version 3 in T32; 4 in V3.4 T62): v3 and v4, strict fields, UTC timestamps.
import { describe, expect, test } from "vitest";
import {
  defaultExportFilename,
  isNewerTimestamp,
  parseExportBundle,
  stringifyExportBundle,
} from "../../../src/lib/sync/bundle";

const T = "2026-01-01T00:00:00.000Z";
const valid = () => ({
  format_version: 3,
  exported_at: T,
  activities: [
    { uuid: "a1", topic: "Read", colour: "#AAAAAA", start_at: T, end_at: "open", note: null, category_uuids: ["c2", "c1", "c2"], updated_at: T, deleted_at: null },
  ],
  categories: [
    { uuid: "c1", name: "Work", colour: "#111111", parent_uuid: null, updated_at: T, deleted_at: null },
    { uuid: "c2", name: "Dev", colour: null, parent_uuid: "c1", updated_at: T, deleted_at: null },
  ],
  templates: [{ uuid: "t1", colour: "#222222", topic: "Tpl", note: null, category_uuids: ["c1", "c1"], updated_at: T, deleted_at: null }],
  group_templates: [
    {
      uuid: "g1",
      name: "Morning",
      updated_at: T,
      deleted_at: null,
      members: [{ uuid: "m1", colour: "#333333", topic: "Run", note: null, category_uuids: ["c2"], offset_min: 0, duration_min: 30 }],
    },
  ],
  plan_instances: [{ uuid: "p1", name: "Morning", origin_at: T, member_uuids: ["a1"], updated_at: T, deleted_at: null }],
});
type Bundle = ReturnType<typeof valid>;
/** valid() as format_version 4: each record carries its station columns and bend (V3.4 T62). */
const v4 = () => {
  const o = valid();
  return {
    ...o,
    format_version: 4,
    activities: [{ ...o.activities[0], start_col: 2, end_col: 0, turn_min: 30 }],
    group_templates: [{ ...o.group_templates[0], members: [{ ...o.group_templates[0].members[0], start_col: 1, end_col: 1, turn_min: null }] }],
  };
};
/** v4() as format_version 5: each record carries its stations' slots too (V3.4 T69). */
const v5 = () => {
  const o = v4();
  return {
    ...o,
    format_version: 5,
    activities: [{ ...o.activities[0], start_slot: 1, end_slot: -1 }],
    group_templates: [{ ...o.group_templates[0], members: [{ ...o.group_templates[0].members[0], start_slot: 0, end_slot: 1 }] }],
  };
};
const parse = (o: unknown) => parseExportBundle(JSON.stringify(o));
/** valid() with one record of `list` patched; `undefined` values drop the key from the JSON. */
const withRow = <K extends "activities" | "categories" | "templates" | "plan_instances">(list: K, patch: Record<string, unknown>) => {
  const o = valid();
  return { ...o, [list]: [{ ...o[list][0], ...patch }] } as Bundle;
};
const withGroup = (patch: Record<string, unknown>) => ({ ...valid(), group_templates: [{ ...valid().group_templates[0], ...patch }] });

describe("parseExportBundle", () => {
  test("valid v3 bundle; tag uuids keep pick order and are de-duplicated", () => {
    const b = parse(valid());
    expect(b.format_version).toBe(6); // read as the current version
    expect(b.activities[0]).toMatchObject({ start_col: null, end_col: null, turn_min: null, start_slot: 0, end_slot: 0 }); // unplaced
    expect(b.group_templates[0].members[0]).toMatchObject({ start_col: null, end_col: null, turn_min: null });
    expect(b.activities[0].category_uuids).toEqual(["c2", "c1"]);
    expect(b.templates[0].category_uuids).toEqual(["c1"]);
    expect(b.categories[1]).toMatchObject({ colour: null, parent_uuid: "c1" });
    expect(b.activities[0].end_at).toBe("open");
  });

  test("valid v4 bundle keeps each record's columns and bend; its stations arrive in the centre slot", () => {
    const b = parse(v4());
    expect(b.format_version).toBe(6);
    expect(b.activities[0]).toMatchObject({ start_col: 2, end_col: 0, turn_min: 30, start_slot: 0, end_slot: 0 });
    expect(b.group_templates[0].members[0]).toMatchObject({ start_col: 1, end_col: 1, turn_min: null, start_slot: 0, end_slot: 0 });
  });

  test("valid v5 bundle keeps each station's slot (V3.4 T69)", () => {
    const b = parse(v5());
    expect(b.activities[0]).toMatchObject({ start_col: 2, end_col: 0, start_slot: 1, end_slot: -1 });
    expect(b.group_templates[0].members[0]).toMatchObject({ start_slot: 0, end_slot: 1 });
  });

  test.each([
    ["not json", "{", "Invalid JSON file"],
    ["v2 file", { ...valid(), format_version: 2 }, "Unsupported format_version: 2 (expected 3, 4, 5 or 6)"],
    ["v7 file", { ...valid(), format_version: 7 }, "Unsupported format_version: 7"],
    ["v4 with a slot", { ...v4(), activities: [{ ...v4().activities[0], start_slot: 0 }] }, "activities[0] has unknown field start_slot"],
    ["v5 without a slot", { ...v5(), activities: [{ ...v5().activities[0], end_slot: undefined }] }, "activities[0].end_slot is required"],
    ["v5 slot out of range", { ...v5(), activities: [{ ...v5().activities[0], start_slot: 2 }] }, "start_slot must be -1, 0 or 1"],
    ["v3 with a Line field", withRow("activities", { start_col: 0 }), "activities[0] has unknown field start_col"],
    ["v4 without a Line field", { ...v4(), activities: [{ ...v4().activities[0], turn_min: undefined }] }, "activities[0].turn_min is required"],
    ["v4 negative column", { ...v4(), activities: [{ ...v4().activities[0], start_col: -1 }] }, "start_col must be a whole number from 0, or null"],
    ["v4 fractional bend", { ...v4(), activities: [{ ...v4().activities[0], turn_min: 1.5 }] }, "turn_min must be a whole number from 0, or null"],
    ["v4 member without columns", { ...v4(), group_templates: [{ ...v4().group_templates[0], members: [valid().group_templates[0].members[0]] }] }, "members[0].start_col is required"],
    ["v1 file", { ...valid(), format_version: 1 }, "Unsupported format_version: 1"],
    ["activities not array", { ...valid(), activities: {} }, "activities must be an array"],
    ["missing group_templates", { ...valid(), group_templates: undefined }, "group_templates must be an array"],
    ["missing plan_instances", { ...valid(), plan_instances: undefined }, "plan_instances must be an array"],
    ["local start time", withRow("activities", { start_at: "2026-01-01T10:00:00" }), "start_at must be a UTC instant"],
    ["unknown activity field", withRow("activities", { category_uuid: "c1" }), "activities[0] has unknown field category_uuid"],
    ["missing activity tags", withRow("activities", { category_uuids: undefined }), "activities[0].category_uuids is required"],
    ["activity tag not found", withRow("activities", { category_uuids: ["zz"] }), "activities[0].category_uuids[0] does not match any category"],
    ["unknown category field", withRow("categories", { extra: 1 }), "categories[0] has unknown field extra"],
    ["missing category colour", withRow("categories", { colour: undefined }), "categories[0].colour is required"],
    ["unknown template field", withRow("templates", { extra: 1 }), "has unknown field extra"],
    ["missing template field", withRow("templates", { note: undefined }), "templates[0].note is required"],
    ["empty template topic", withRow("templates", { topic: " " }), "topic must be a non-empty string"],
    ["template tag not found", withRow("templates", { category_uuids: ["zz"] }), "does not match any category"],
    ["member beyond 168h", withGroup({ members: [{ ...valid().group_templates[0].members[0], offset_min: 10080 }] }), "outside 0…168h"],
    ["plan member not found", withRow("plan_instances", { member_uuids: ["zz"] }), "does not match any activity"],
    ["plan origin not UTC", withRow("plan_instances", { origin_at: "today" }), "origin_at must be a UTC instant"],
  ])("rejects: %s", (_name, input, message) => {
    expect(() => parseExportBundle(typeof input === "string" ? input : JSON.stringify(input))).toThrow(message);
  });

  test.each([
    ["exported_at", { ...valid(), exported_at: "2026-01-01" }, "exported_at must be a UTC instant"],
    ["activity updated_at", withRow("activities", { updated_at: "yesterday" }), "activities[0].updated_at must be a UTC instant"],
    ["activity deleted_at", withRow("activities", { deleted_at: "2026-01-01 10:00:00" }), "activities[0].deleted_at must be a UTC instant or null"],
    ["category updated_at", withRow("categories", { updated_at: "x" }), "categories[0].updated_at must be a UTC instant"],
    ["template updated_at", withRow("templates", { updated_at: "x" }), "templates[0].updated_at must be a UTC instant"],
    ["group updated_at", withGroup({ updated_at: "x" }), "group_templates[0].updated_at must be a UTC instant"],
    ["plan deleted_at", withRow("plan_instances", { deleted_at: "x" }), "plan_instances[0].deleted_at must be a UTC instant or null"],
  ])("CQ-3.10: rejects a non-UTC %s", (_name, input, message) => {
    expect(() => parse(input)).toThrow(message);
  });
});

describe("malformed input is rejected with the field named (T33)", () => {
  test.each([
    ["root not an object", "[]", "root must be an object"],
    ["categories not an array", JSON.stringify({ ...valid(), categories: {} }), "categories must be an array"],
    ["templates not an array", JSON.stringify({ ...valid(), templates: 1 }), "templates must be an array"],
    ["activity not an object", JSON.stringify({ ...valid(), activities: [1] }), "activities[0] must be an object"],
    ["category not an object", JSON.stringify({ ...valid(), categories: ["x"] }), "categories[0] must be an object"],
    ["template not an object", JSON.stringify({ ...valid(), templates: [null] }), "templates[0] must be an object"],
    ["group not an object", JSON.stringify({ ...valid(), group_templates: [1] }), "group_templates[0] must be an object"],
    ["member not an object", JSON.stringify(withGroup({ members: [1] })), "group_templates[0].members[0] must be an object"],
    ["members not an array", JSON.stringify(withGroup({ members: {} })), "group_templates[0].members must be an array"],
    ["plan not an object", JSON.stringify({ ...valid(), plan_instances: [1] }), "plan_instances[0] must be an object"],
    ["uuid not a string", JSON.stringify(withRow("activities", { uuid: 5 })), "activities[0].uuid must be a string"],
    ["note not a string", JSON.stringify(withRow("activities", { note: 5 })), "activities[0].note must be a string or null"],
    ["tags not an array", JSON.stringify(withRow("activities", { category_uuids: "c1" })), "activities[0].category_uuids must be an array"],
    ["empty tag uuid", JSON.stringify(withRow("templates", { category_uuids: [""] })), "templates[0].category_uuids[0] must be a non-empty string"],
    ["empty template colour", JSON.stringify(withRow("templates", { colour: " " })), "templates[0].colour must be a non-empty string"],
    ["empty group name", JSON.stringify(withGroup({ name: " " })), "group_templates[0].name must be a non-empty string"],
    ["empty member topic", JSON.stringify(withGroup({ members: [{ ...valid().group_templates[0].members[0], topic: "" }] })), "members[0].topic must be a non-empty string"],
    ["empty member colour", JSON.stringify(withGroup({ members: [{ ...valid().group_templates[0].members[0], colour: "" }] })), "members[0].colour must be a non-empty string"],
    ["member offset not a number", JSON.stringify(withGroup({ members: [{ ...valid().group_templates[0].members[0], offset_min: "0" }] })), "members[0].offset_min must be a number"],
    ["negative member span", JSON.stringify(withGroup({ members: [{ ...valid().group_templates[0].members[0], duration_min: -1 }] })), "offset_min and duration_min must be >= 0"],
    ["empty plan name", JSON.stringify(withRow("plan_instances", { name: " " })), "plan_instances[0].name must be a non-empty string"],
  ])("%s", (_name, text, message) => {
    expect(() => parseExportBundle(text)).toThrow(message);
  });
});

describe("duplicate uuids are rejected with both positions named (T45, QA-N12)", () => {
  const twice = <K extends "activities" | "categories" | "templates" | "plan_instances">(list: K) => {
    const o = valid();
    return { ...o, [list]: [o[list][0], { ...o[list][0] }] };
  };
  const member = valid().group_templates[0].members[0];
  test.each([
    ["activities", twice("activities"), "activities[1].uuid duplicates activities[0]"],
    ["categories", { ...valid(), categories: [valid().categories[0], { ...valid().categories[0] }] }, "categories[1].uuid duplicates categories[0]"],
    ["templates", twice("templates"), "templates[1].uuid duplicates templates[0]"],
    ["plans", twice("plan_instances"), "plan_instances[1].uuid duplicates plan_instances[0]"],
    ["groups", { ...valid(), group_templates: [valid().group_templates[0], { ...valid().group_templates[0], members: [] }] }, "group_templates[1].uuid duplicates group_templates[0]"],
    ["members of one group", withGroup({ members: [member, { ...member }] }), "group_templates[0].members[1].uuid duplicates group_templates[0].members[0]"],
    [
      "members of two groups",
      { ...valid(), group_templates: [valid().group_templates[0], { ...valid().group_templates[0], uuid: "g2", members: [{ ...member }] }] },
      "group_templates[1].members[0].uuid duplicates group_templates[0].members[0]",
    ],
  ])("%s", (_name, bundle, message) => {
    expect(() => parse(bundle)).toThrow(message);
  });

  test("the same uuid in two different lists is fine (different tables)", () => {
    const o = valid();
    expect(() => parse({ ...o, templates: [{ ...o.templates[0], uuid: "a1" }] })).not.toThrow();
  });
});

describe("category tree (T33)", () => {
  const cat = (uuid: string, parent_uuid: string | null, deleted_at: string | null = null) => ({
    uuid, name: uuid.toUpperCase(), colour: null, parent_uuid, updated_at: T, deleted_at,
  });
  const withCats = (categories: ReturnType<typeof cat>[]) => ({ ...valid(), categories });

  test("parents come first; siblings keep file order", () => {
    const b = parse(withCats([cat("c3", "c1"), cat("c2", "c1"), cat("c1", null)]));
    expect(b.categories.map((c) => c.uuid)).toEqual(["c1", "c3", "c2"]);
  });

  test.each([
    ["missing parent", [cat("c1", null), cat("c2", "zz")], "categories[1].parent_uuid does not match any category"],
    ["loop", [cat("c1", "c2"), cat("c2", "c1")], "categories[0] is its own ancestor"],
    ["loop of deletions", [cat("c1", "c2", T), cat("c2", "c1", T)], "categories[0] is its own ancestor"],
    ["fourth tier", [cat("c1", null), cat("c2", "c1"), cat("c3", "c2"), cat("c4", "c3")], 'categories[3] ("C4") nests deeper than grandchild'],
  ])("rejects: %s", (_name, categories, message) => {
    expect(() => parse(withCats(categories))).toThrow(message);
  });
});

describe("helpers", () => {
  test("isNewerTimestamp compares instants, not strings", () => {
    expect(isNewerTimestamp("2026-01-02T00:00:00Z", "2026-01-01T00:00:00Z")).toBe(true);
    expect(isNewerTimestamp("2026-01-01T00:00:00Z", "2026-01-01T00:00:00.000Z")).toBe(false);
    expect(isNewerTimestamp("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.001Z")).toBe(false);
  });

  test("filename uses the local date; stringify is pretty JSON with a trailing newline", () => {
    expect(defaultExportFilename(new Date(2026, 0, 5))).toBe("timetrack-export-20260105.json");
    expect(stringifyExportBundle(parse(valid()))).toMatch(/^\{\n {2}"format_version": 6,[\s\S]*\}\n$/);
  });
});

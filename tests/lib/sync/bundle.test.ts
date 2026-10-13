// Bundle parser (V3.3 T31; format_version 3 in T32): v3 only, strict fields, UTC timestamps.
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
    expect(b.format_version).toBe(3);
    expect(b.activities[0].category_uuids).toEqual(["c2", "c1"]);
    expect(b.templates[0].category_uuids).toEqual(["c1"]);
    expect(b.categories[1]).toMatchObject({ colour: null, parent_uuid: "c1" });
    expect(b.activities[0].end_at).toBe("open");
  });

  test.each([
    ["not json", "{", "Invalid JSON file"],
    ["v2 file", { ...valid(), format_version: 2 }, "Unsupported format_version: 2 (expected 3)"],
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

describe("helpers", () => {
  test("isNewerTimestamp compares instants, not strings", () => {
    expect(isNewerTimestamp("2026-01-02T00:00:00Z", "2026-01-01T00:00:00Z")).toBe(true);
    expect(isNewerTimestamp("2026-01-01T00:00:00Z", "2026-01-01T00:00:00.000Z")).toBe(false);
    expect(isNewerTimestamp("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.001Z")).toBe(false);
  });

  test("filename uses the local date; stringify is pretty JSON with a trailing newline", () => {
    expect(defaultExportFilename(new Date(2026, 0, 5))).toBe("timetrack-export-20260105.json");
    expect(stringifyExportBundle(parse(valid()))).toMatch(/^\{\n {2}"format_version": 3,[\s\S]*\}\n$/);
  });
});

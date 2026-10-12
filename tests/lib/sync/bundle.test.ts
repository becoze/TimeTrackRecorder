// Characterization: pins today's behaviour (V3.3 T31). format_version 2.
import { describe, expect, test } from "vitest";
import {
  defaultExportFilename,
  isNewerTimestamp,
  parseExportBundle,
  stringifyExportBundle,
} from "../../../src/lib/sync/bundle";

const T = "2026-01-01T00:00:00.000Z";
const valid = () => ({
  format_version: 2,
  exported_at: T,
  activities: [
    { uuid: "a1", topic: "Read", colour: "#AAAAAA", start_at: T, end_at: "open", note: null, updated_at: T, deleted_at: null },
  ],
  categories: [
    { uuid: "c1", name: "Work", colour: "#111111", parent_uuid: null, updated_at: T, deleted_at: null },
    { uuid: "c2", name: "Dev", updated_at: T, deleted_at: null, parent_uuid: "c1" },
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
const parse = (o: unknown) => parseExportBundle(JSON.stringify(o));

describe("parseExportBundle", () => {
  test("valid v2 bundle; duplicate tag uuids are de-duplicated; missing colour → null", () => {
    const b = parse(valid());
    expect(b.templates[0].category_uuids).toEqual(["c1"]);
    expect(b.categories[1]).toMatchObject({ colour: null, parent_uuid: "c1" });
    expect(b.activities[0].end_at).toBe("open");
  });

  test("PINNED: CQ-B.1 — activities carry no tags in v2 (fixed by bundle v3 in T32)", () => {
    expect(Object.keys(parse(valid()).activities[0])).not.toContain("category_uuids");
  });

  test("CQ-4c.2: group_templates / plan_instances are optional in v2", () => {
    const o: Record<string, unknown> = valid();
    delete o.group_templates;
    delete o.plan_instances;
    const b = parse(o);
    expect(b.group_templates).toEqual([]);
    expect(b.plan_instances).toEqual([]);
  });

  test.each([
    ["not json", "{", "Invalid JSON file"],
    ["wrong version", { ...valid(), format_version: 1 }, "Unsupported format_version: 1"],
    ["activities not array", { ...valid(), activities: {} }, "activities must be an array"],
    ["local start time", { ...valid(), activities: [{ ...valid().activities[0], start_at: "2026-01-01T10:00:00" }] }, "start_at must be a UTC instant"],
    ["unknown template field", { ...valid(), templates: [{ ...valid().templates[0], extra: 1 }] }, "has unknown field extra"],
    ["missing template field", { ...valid(), templates: [{ ...valid().templates[0], note: undefined }] }, "templates[0].note is required"],
    ["empty template topic", { ...valid(), templates: [{ ...valid().templates[0], topic: " " }] }, "topic must be a non-empty string"],
    ["template tag not found", { ...valid(), templates: [{ ...valid().templates[0], category_uuids: ["zz"] }] }, "does not match any category"],
    ["member beyond 168h", { ...valid(), group_templates: [{ ...valid().group_templates[0], members: [{ ...valid().group_templates[0].members[0], offset_min: 10080 }] }] }, "outside 0…168h"],
    ["plan member not found", { ...valid(), plan_instances: [{ ...valid().plan_instances[0], member_uuids: ["zz"] }] }, "does not match any activity"],
    ["plan origin not UTC", { ...valid(), plan_instances: [{ ...valid().plan_instances[0], origin_at: "today" }] }, "origin_at must be a UTC instant"],
  ])("rejects: %s", (_name, input, message) => {
    expect(() => parseExportBundle(typeof input === "string" ? input : JSON.stringify(input))).toThrow(message);
  });

  test("PINNED: CQ-3.10 — updated_at is not validated (any string passes)", () => {
    expect(() => parse({ ...valid(), activities: [{ ...valid().activities[0], updated_at: "yesterday" }] })).not.toThrow();
  });
});

describe("helpers", () => {
  test("isNewerTimestamp compares instants; PINNED CQ-3.10 string fallback", () => {
    expect(isNewerTimestamp("2026-01-02T00:00:00Z", "2026-01-01T00:00:00Z")).toBe(true);
    expect(isNewerTimestamp("2026-01-01T00:00:00Z", "2026-01-01T00:00:00.000Z")).toBe(false);
    expect(isNewerTimestamp("b", "a")).toBe(true); // falls back to string compare
  });

  test("filename uses the local date; stringify is pretty JSON with a trailing newline", () => {
    expect(defaultExportFilename(new Date(2026, 0, 5))).toBe("timetrack-export-20260105.json");
    expect(stringifyExportBundle(parse(valid()))).toMatch(/^\{\n {2}"format_version": 2,[\s\S]*\}\n$/);
  });
});

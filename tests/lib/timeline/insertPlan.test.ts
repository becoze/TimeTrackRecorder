// Pure plan helpers (V3.3 T38): member placement, which activity to select, the shift mirror.
import { describe, expect, test } from "vitest";
import { pickFirstPlaced, planOffsets } from "../../../src/lib/timeline/insertPlan";
import { shiftedRow } from "../../../src/lib/timeline/planMath";
import { DOING_END } from "../../../src/lib/timeline/doing";

describe("planOffsets", () => {
  test("members land at origin + offset, lasting their duration", () => {
    const members = [
      { offset_min: 0, duration_min: 30 },
      { offset_min: 90, duration_min: 0 },
    ];
    expect(planOffsets(members, "2026-01-01T09:00:00.000Z").map(({ start, end }) => [start, end])).toEqual([
      ["2026-01-01T09:00:00.000Z", "2026-01-01T09:30:00.000Z"],
      ["2026-01-01T10:30:00.000Z", "2026-01-01T10:30:00.000Z"],
    ]);
  });
});

describe("pickFirstPlaced", () => {
  test("earliest offset, then lowest lane (none last), then member order", () => {
    expect(
      pickFirstPlaced([
        { key: "late", offset: 10, lane: 0, sort: 1 },
        { key: "noLane", offset: 0, lane: null, sort: 1 },
        { key: "lane2", offset: 0, lane: 2, sort: 3 },
        { key: "lane1b", offset: 0, lane: 1, sort: 5 },
        { key: "lane1a", offset: 0, lane: 1, sort: 4 },
      ]),
    ).toBe("lane1a");
  });
});

describe("shiftedRow", () => {
  test("moves start and end, keeps an open end, takes the stamp", () => {
    const row = { id: 1, start_at: "2026-01-01T00:00:00Z", end_at: DOING_END, updated_at: "old" };
    expect(shiftedRow(row, -90_000, "new")).toEqual({
      id: 1,
      start_at: "2025-12-31T23:58:30.000Z",
      end_at: DOING_END,
      updated_at: "new",
    });
  });
});

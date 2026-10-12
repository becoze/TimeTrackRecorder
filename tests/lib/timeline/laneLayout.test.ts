// Characterization: pins today's behaviour (V3.3 T31).
import { describe, expect, test } from "vitest";
import {
  assignLanes,
  candidateLanesForSnap,
  laneIndexFromContentX,
  nearestLane,
  spansOverlap,
  spineXFromContentX,
} from "../../../src/lib/timeline/laneLayout";

const lanes = (items: Parameters<typeof assignLanes>[0]) =>
  Object.fromEntries(assignLanes(items).map((l) => [l.id, [l.lane, l.laneCount]]));

describe("spansOverlap", () => {
  test("touching endpoints share a spine (junction), overlaps don't", () => {
    expect(spansOverlap(0, 60, 60, 120)).toBe(false);
    expect(spansOverlap(0, 60, 59, 120)).toBe(true);
  });

  test("a Dot overlaps a Line only strictly inside it", () => {
    expect(spansOverlap(30, 30, 0, 60)).toBe(true);
    expect(spansOverlap(0, 0, 0, 60)).toBe(false);
    expect(spansOverlap(60, 60, 0, 60)).toBe(false);
    expect(spansOverlap(30, 30, 30, 30)).toBe(false); // two Dots never overlap
  });
});

describe("assignLanes", () => {
  test("leftmost free column; non-overlapping spans reuse lane 0", () => {
    expect(
      lanes([
        { id: "a", startMinutes: 0, endMinutes: 60 },
        { id: "b", startMinutes: 30, endMinutes: 90 },
        { id: "c", startMinutes: 60, endMinutes: 120 },
        { id: "d", startMinutes: 200, endMinutes: 260 },
      ]),
    ).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 2] });
  });

  test("preferredLane changes who is placed first, never leaves a gap", () => {
    expect(
      lanes([
        { id: "a", startMinutes: 0, endMinutes: 60 },
        { id: "b", startMinutes: 30, endMinutes: 90, preferredLane: 0 },
      ]),
    ).toEqual({ a: [1, 2], b: [0, 2] });
    expect(lanes([{ id: "solo", startMinutes: 0, endMinutes: 60, preferredLane: 3 }])).toEqual({ solo: [0, 1] });
  });

  test("fixedLane is placed before packing (overnight continuation keeps its column)", () => {
    expect(
      lanes([
        { id: "carry", startMinutes: 0, endMinutes: 120, fixedLane: 1 },
        { id: "new", startMinutes: 30, endMinutes: 60 },
      ]),
    ).toEqual({ carry: [1, 2], new: [0, 2] });
  });

  test("HH:MM strings are accepted; reversed end collapses to start", () => {
    expect(assignLanes([{ id: 1, start_time: "09:00", end_time: "08:00" }])).toEqual([{ id: 1, lane: 0, laneCount: 1 }]);
  });

  test("empty input has no lanes", () => {
    expect(assignLanes([])).toEqual([]);
  });
});

describe("snap helpers", () => {
  test("candidate lanes = leftmost free + lanes of overlapping peers", () => {
    const others = [
      { id: "x", start: 0, end: 60, lane: 0 },
      { id: "y", start: 30, end: 90, lane: 1 },
      { id: "z", start: 200, end: 260, lane: 2 },
    ];
    expect(candidateLanesForSnap({ id: "d", start: 40, end: 50 }, others)).toEqual([0, 1, 2]);
    expect(candidateLanesForSnap({ id: "d", start: 100, end: 150 }, others)).toEqual([0]);
  });

  test("nearestLane picks the closest candidate, first on ties", () => {
    expect(nearestLane([0, 2, 4], 3)).toBe(2);
    expect(nearestLane([], 3)).toBe(3);
    expect(nearestLane([], -2)).toBe(0);
  });

  test("content X → column index and clamped spine X", () => {
    // origin = axis 56 + inset 8 + gutter 0 = 64; pitch = 24 + 8
    expect(laneIndexFromContentX(60, 56, 8, 24, 8)).toBe(0);
    expect(laneIndexFromContentX(64 + 12 + 32, 56, 8, 24, 8)).toBe(1);
    expect(spineXFromContentX(0, 56, 8, 12, 400)).toBe(76);
    expect(spineXFromContentX(1000, 56, 8, 12, 400)).toBe(384);
    expect(spineXFromContentX(200, 56, 8, 12, 400)).toBe(200);
  });
});

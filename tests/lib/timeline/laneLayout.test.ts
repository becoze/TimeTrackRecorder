// Characterization: pins today's behaviour (V3.3 T31).
import { describe, expect, test } from "vitest";
import { assignLanes, spansOverlap } from "../../../src/lib/timeline/laneLayout";
import { parseTimeToMinutes } from "../../../src/lib/timeline/timeMath";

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
  test("leftmost free column and reuse when endpoints touch", () => {
    const lanes = assignLanes([
      { id: 1, startMinutes: 0, endMinutes: 60 },
      { id: 2, startMinutes: 30, endMinutes: 90 },
      { id: 3, startMinutes: 60, endMinutes: 120 },
      { id: 4, startMinutes: 200, endMinutes: 260 },
    ]);
    expect([...lanes.values()]).toEqual([0, 1, 0, 0]);
  });

  test("preferredLane changes who is placed first, never leaves a gap", () => {
    const first = { id: 1, startMinutes: 0, endMinutes: 60 };
    const other = { id: 2, startMinutes: 30, endMinutes: 90, preferredLane: 3 };
    expect([...assignLanes([first, other])]).toEqual([[1, 1], [2, 0]]);
    expect(assignLanes([other]).get(2)).toBe(0);
  });

  test("fixedLane is placed before packing, even after an unplaced row", () => {
    const lanes = assignLanes([
      { id: 2, startMinutes: 30, endMinutes: 60 },
      { id: 1, startMinutes: 0, endMinutes: 120, fixedLane: 1 },
      { id: 3, startMinutes: 0, endMinutes: 120, fixedLane: 0 },
    ]);
    expect([...lanes]).toEqual([[2, 2], [1, 1], [3, 0]]);
  });

  test("fully placed rows keep their order and columns, even when overlapping", () => {
    const lanes = assignLanes([
      { id: 3, startMinutes: 30, endMinutes: 90, fixedLane: 4 },
      { id: 1, startMinutes: 0, endMinutes: 60, fixedLane: 4 },
    ]);
    expect([...lanes]).toEqual([[3, 4], [1, 4]]);
  });

  test("a reversed end collapses to a Dot at the start", () => {
    const lanes = assignLanes([
      { id: 1, startMinutes: parseTimeToMinutes("09:00"), endMinutes: parseTimeToMinutes("08:00") },
      { id: 2, startMinutes: 510, endMinutes: 570 },
    ]);
    expect([...lanes]).toEqual([[1, 1], [2, 0]]);
  });

  test("empty input has no lanes", () => {
    expect(assignLanes([]).size).toBe(0);
  });
});

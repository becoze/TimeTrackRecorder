// A Line's path (V3.4 T62, rule "Drawing"): straight in one column; one S-bend between two,
// never flatter than 45° from vertical while there is room, steepening smoothly when there isn't.
import { describe, expect, test } from "vitest";
import { BEND_CORNER_PX, bendCentreY, linePath, type Pt } from "../../../src/lib/timeline/linePath";

/** Angle of each chord from vertical, degrees (0 = straight down, 90 = flat). */
const chordAngles = (pts: Pt[]) =>
  pts.slice(1).map((p, i) => (Math.atan2(Math.abs(p.x - pts[i].x), p.y - pts[i].y) * 180) / Math.PI);
const maxAngle = (pts: Pt[]) => Math.max(...chordAngles(pts));

describe("linePath", () => {
  test("one column: a straight line between the stations", () => {
    const p = linePath({ x: 100, y: 0 }, { x: 100, y: 300 }, 150);
    expect(p.points).toEqual([{ x: 100, y: 0 }, { x: 100, y: 300 }]);
  });

  test("two columns with room: starts and ends exactly at the stations; 45° at most, exactly 45° across", () => {
    const a = { x: 100, y: 0 };
    const b = { x: 228, y: 400 };
    const p = linePath(a, b, 200);
    expect(p.points[0]).toEqual(a);
    expect(p.points[p.points.length - 1]).toEqual(b);
    expect(maxAngle(p.points)).toBeCloseTo(45, 6);
    // the diagonal is centred on the bend: it crosses the middle X at turnY
    const mid = p.points.findIndex((q) => q.x > 164);
    const [q0, q1] = [p.points[mid - 1], p.points[mid]];
    expect(q0.y + ((q1.y - q0.y) * (164 - q0.x)) / (q1.x - q0.x)).toBeCloseTo(200, 6);
  });

  test("no kink: along the path the direction turns gradually, never by a jump", () => {
    const p = linePath({ x: 100, y: 0 }, { x: 292, y: 500 }, 250);
    const angles = chordAngles(p.points);
    const steps = angles.slice(1).map((a, i) => Math.abs(a - angles[i]));
    expect(Math.max(...steps)).toBeLessThan(45 / 6); // a corner's 45° spread over its chords
  });

  test("stations too close for 45° steepen the diagonal, smoothly, up to flat", () => {
    const tops = [128, 96, 64, 32, 8, 0].map((room) => maxAngle(linePath({ x: 100, y: 0 }, { x: 228, y: room }, room / 2).points));
    expect(tops[0]).toBeCloseTo(45, 6); // exactly enough room
    for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
    expect(tops[tops.length - 1]).toBeCloseTo(90, 6); // same height: flat
  });

  test("the bend stays inside the Line: a bend asked for past either end is moved in", () => {
    const early = linePath({ x: 100, y: 100 }, { x: 164, y: 500 }, -50).points;
    expect(early.every((q) => q.y >= 100 && q.y <= 500)).toBe(true);
    expect(early.find((q) => q.x > 100)?.y).toBeGreaterThanOrEqual(100);
    const late = linePath({ x: 100, y: 100 }, { x: 164, y: 500 }, 900).points;
    expect(late.every((q) => q.y >= 100 && q.y <= 500)).toBe(true);
  });

  test("corners round over at most the corner radius", () => {
    const p = linePath({ x: 100, y: 0 }, { x: 228, y: 400 }, 200);
    const firstOff = p.points.findIndex((q) => q.x !== 100);
    expect(200 - 64 - p.points[firstOff - 1].y).toBeLessThanOrEqual(BEND_CORNER_PX + 1e-9);
  });
});

describe("bendCentreY", () => {
  test("the middle by default; turn_min minutes after the start; held inside the Line", () => {
    expect(bendCentreY(100, 300, null, 60)).toBe(200);
    expect(bendCentreY(100, 300, 15, 60)).toBe(150);
    expect(bendCentreY(100, 300, 90, 60)).toBe(300);
    expect(bendCentreY(100, 100, null, 0)).toBe(100);
  });
});

// A Line's path (V3.4 T62, rule "Drawing"): straight in one column; one S-bend between two,
// never flatter than 45° from vertical while there is room, steepening smoothly when there isn't.
import { describe, expect, test } from "vitest";
import { BEND_CORNER_PX, bendCentreY, linePath, turnAtY, type Pt } from "../../../src/lib/timeline/linePath";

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

describe("turnAtY: which way the path runs under the Doing head (V3.4 T79)", () => {
  /** The head's half length, px: it looks this far back and ahead along the path (Q2). */
  const HEAD = 13;
  const turn = (points: Pt[], y: number) => (turnAtY(points, y, HEAD) * 180) / Math.PI;

  test("straight down on the legs, to the number; along the diagonal, to either side", () => {
    const right = linePath({ x: 100, y: 0 }, { x: 164, y: 300 }, 150).points;
    const left = linePath({ x: 164, y: 0 }, { x: 100, y: 300 }, 150).points;
    expect(turnAtY(right, 60, HEAD)).toBe(0);
    expect(turnAtY(right, 280, HEAD)).toBe(0);
    expect(turn(right, 150)).toBeCloseTo(45, 6);
    expect(turn(left, 150)).toBeCloseTo(-45, 6);
    expect(turnAtY([{ x: 100, y: 0 }, { x: 100, y: 300 }], 150, HEAD)).toBe(0);
  });

  test("a Line too short for 45°: as flat as the Line, no cap (Q3)", () => {
    const short = linePath({ x: 100, y: 0 }, { x: 228, y: 64 }, 32).points;
    expect(turn(short, 32)).toBeCloseTo((Math.atan2(128, 64) * 180) / Math.PI, 6); // 63.4°
  });

  test("no path to ride (both stations at one place): straight down", () => {
    expect(turnAtY([{ x: 100, y: 50 }, { x: 100, y: 50 }], 50, HEAD)).toBe(0);
  });

  /** The most the head turns for each px of `u`, moved in quarter px from `from` to `to`; null: now is off the Line. */
  function steepestTurn(from: number, to: number, at: (u: number) => { path: Pt[]; now: number } | null) {
    const STEP = 0.25;
    let most = 0;
    let before: number | null = null;
    for (let u = from; u <= to; u += STEP) {
      const s = at(u);
      const now = s && turn(s.path, s.now);
      if (now != null && before != null) most = Math.max(most, Math.abs(now - before) / STEP);
      before = now;
    }
    return most;
  }
  /** A Line between two stations in px, its bend `turnMin` px after the start (null: its middle). */
  const line = (a: Pt, b: Pt, turnPx: number | null = null) => linePath(a, b, bendCentreY(a.y, b.y, turnPx, b.y - a.y)).points;
  const across = (a: Pt, b: Pt, now: number, turnPx: number | null = null) =>
    now > a.y && now <= b.y ? { path: line(a, b, turnPx), now } : null;

  test("now passing through a bend turns the head little by little", () => {
    const path = line({ x: 100, y: 0 }, { x: 164, y: 300 });
    expect(steepestTurn(1, 299, (now) => ({ path, now }))).toBeLessThan(1.5); // 0.1° a second at 100%
  });

  test("a running Doing, its bend closing just behind now: no snap from 45° to straight", () => {
    // The bend is set 100 px after the start; now runs on past it. The exact tangent jumps 42° here.
    expect(steepestTurn(20, 240, (now) => across({ x: 100, y: 0 }, { x: 164, y: now }, now, Math.min(100, now)))).toBeLessThan(4);
  });

  test.each([0.3, 0.45, 0.5, 0.55, 0.9])("a station dragged over eight columns, now %s of the way down: never a jump (Q6)", (f) => {
    const now = 300 * f;
    expect(steepestTurn(-256, 256, (x) => across({ x: 0, y: 0 }, { x, y: 300 }, now))).toBeLessThan(5); // the end
    expect(steepestTurn(-256, 256, (x) => across({ x, y: 0 }, { x: 0, y: 300 }, now))).toBeLessThan(5); // the start
  });

  test.each([64, 192])("a station dragged in time, its Line %s px across: never a jump (Q6)", (dx) => {
    for (const now of [100, 150, 200]) {
      expect(steepestTurn(60, 500, (y) => across({ x: 0, y: 0 }, { x: dx, y }, now))).toBeLessThan(5); // the end
      expect(steepestTurn(-200, 290, (y) => across({ x: 0, y }, { x: dx, y: 300 }, now))).toBeLessThan(5); // the start
    }
  });

  test.each([300, 60, 30, 15])("a running Doing %s px long, its end dragged over eight columns: never a jump (Q6)", (len) => {
    expect(steepestTurn(-256, 256, (x) => across({ x: 0, y: 0 }, { x, y: len }, len))).toBeLessThan(6);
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

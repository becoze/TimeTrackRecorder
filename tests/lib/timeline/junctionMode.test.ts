// Junction mode's maths (V3.4 T65 Q27a–Q64, Q88): who is in a junction, when the toggle greys, how
// far the point may move, and where each member lands.
import { describe, expect, test } from "vitest";
import {
  carryBy,
  clampCarry,
  clampShift,
  groupParts,
  hingeTo,
  junctionFacts,
  membersAt,
  pointOf,
  shiftPoint,
  stationAt,
  type JunctionRow,
} from "../../../src/lib/timeline/junctionMode";
import type { StationSpan } from "../../../src/lib/timeline/stationMoves";

const span = (startAbs: number, endAbs: number, startCol = 0, endCol = startCol, turnMin: number | null = null): StationSpan => ({
  startAbs,
  endAbs,
  startCol,
  endCol,
  startSlot: 0,
  endSlot: 0,
  turnMin,
});
const row = (id: number, s: StationSpan, over: Partial<JunctionRow> = {}): JunctionRow => ({ id, span: s, running: false, timesLocked: false, ...over });
const P = { abs: 600, col: 0 };

describe("members (Q51, Q58; T69 Q36)", () => {
  test("every row with a station at the minute and column, any roles; a Dot is its one station", () => {
    const rows = [
      row(1, span(540, 600)), // ends there
      row(2, span(600, 660)), // starts there
      row(3, span(600, 600)), // a Dot there
      row(4, span(600, 700, 1)), // starts there, but in column 1
      row(5, span(500, 620)), // runs through: no station there
    ];
    expect(membersAt(rows, P).map((m) => `${m.id}:${m.station}`)).toEqual(["1:end", "2:start", "3:dot"]);
    expect(stationAt(span(600, 700, 0, 2), { abs: 700, col: 2 })).toBe("end");
    expect([pointOf(span(540, 600, 0, 2), "end"), pointOf(span(600, 600, 3), "dot")]).toEqual([{ abs: 600, col: 2 }, { abs: 600, col: 3 }]);
  });

  test("the toggle greys with a plan member, or a running Doing's end, in it; Now with a running start (Q41, Q52, Q64)", () => {
    const end = row(1, span(540, 600));
    const start = row(2, span(600, 660));
    expect(junctionFacts(membersAt([end, start], P), true)).toEqual({ on: true, locked: false, nowBlocked: false });
    expect(junctionFacts(membersAt([end, { ...start, timesLocked: true }], P), false).locked).toBe(true);
    expect(junctionFacts(membersAt([{ ...end, running: true }, start], P), false).locked).toBe(true);
    expect(junctionFacts(membersAt([end, { ...start, running: true }], P), false)).toEqual({ on: false, locked: false, nowBlocked: true });
  });
});

describe("moving the point (Q35, Q40, Q64, Q88)", () => {
  const pair = membersAt([row(1, span(540, 600)), row(2, span(600, 660))], P);

  test("within the clock, and every Line kept 5 minutes long; nothing merges", () => {
    expect([clampShift(pair, -5, { min: 0, max: 2000 }), clampShift(pair, 54, { min: 0, max: 2000 }), clampShift(pair, 60, { min: 0, max: 2000 })]).toEqual([-5, 54, 55]);
    expect(clampShift(pair, -60, { min: 0, max: 2000 })).toBe(-55);
    expect(clampShift(pair, -5, { min: 598, max: 2000 })).toBe(-2); // B's start stops at the clock's start
    expect(clampShift(membersAt([row(1, span(540, 600)), row(2, span(600, 603))], P), 1, { min: 0, max: 2000 })).toBe(0); // already short: no further
  });

  test("a Dot in it moves whole, inside the clock", () => {
    const withDot = membersAt([row(1, span(540, 600)), row(2, span(600, 600))], P);
    expect([clampShift(withDot, -100, { min: 0, max: 2000 }), clampShift(withDot, 30, { min: 0, max: 610 })]).toEqual([-55, 10]);
  });

  test("a running Doing's start: its end counts as now (Q64)", () => {
    const running = membersAt([row(1, span(540, 600)), row(2, span(600, 9999), { running: true })], P);
    expect(clampShift(running, 30, { min: 0, max: 2000, now: 620 })).toBe(15);
  });

  test("a hinge: every member's station to the new minute and column, its slot kept; the parts that must be free (Q39, Q85)", () => {
    const rows = [row(1, { ...span(540, 600), endSlot: -1 }), row(2, span(600, 660)), row(3, span(600, 600))];
    const members = membersAt(rows, P);
    const moves = hingeTo(members, 10, 1);
    expect(moves.map((m) => [m.id, m.after.startAbs, m.after.endAbs, m.after.startCol, m.after.endCol, m.after.endSlot])).toEqual([
      [1, 540, 610, 0, 1, -1],
      [2, 610, 660, 1, 0, 0],
      [3, 610, 610, 1, 1, 0],
    ]);
    // Each turned Line holds only the part at the point; the Dot itself.
    expect(groupParts(members, moves, "hinge").map((p) => p.col)).toEqual([1, 1, 1]);
  });

  test("a carry: every member whole by one shift, columns and slots kept; a running Doing's end stays now (Q38, Q64, Q86)", () => {
    const members = membersAt([row(1, span(540, 600)), row(2, span(600, 660), { running: true })], P);
    expect(carryBy(members, 15, 2).map((m) => [m.id, m.after.startAbs, m.after.endAbs, m.after.startCol])).toEqual([
      [1, 555, 615, 2],
      [2, 615, 660, 2],
    ]);
    expect(groupParts(members, carryBy(members, 0, 0), "carry")).toHaveLength(2);
    expect(clampCarry(members, 100, { min: 0, max: 2000, now: 640 })).toBe(35); // the running start stays 5 minutes before now
    expect(clampCarry(members, -600, { min: 0, max: 2000 })).toBe(-540);
    expect(clampCarry(membersAt([row(1, span(540, 600)), row(2, span(600, 660))], P), 2000, { min: 0, max: 700 })).toBe(40);
  });

  test("two starts move alike, a Dot moves whole; a turned Line keeps its bend on the clock (Q7, Q51, Q88)", () => {
    const rows = [row(1, span(600, 700)), row(2, span(600, 660, 0, 1, 30)), row(3, span(600, 600))];
    expect(shiftPoint(membersAt(rows, P), 10).map((m) => [m.id, m.after.startAbs, m.after.endAbs, m.after.turnMin])).toEqual([
      [1, 610, 700, null],
      [2, 610, 660, 20],
      [3, 610, 610, null],
    ]);
  });
});

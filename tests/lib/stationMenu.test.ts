// The station menus' rules (V3.4 T65): which buttons each station shows, where ▲ / ▼, Now and
// Spread put it, and when both stations of a Line show their menus.
import { describe, expect, test } from "vitest";
import {
  bothMenusFit,
  focusedStation,
  inHoverBox,
  menuColumns,
  menuHeight,
  moveStation,
  nudgeMinutes,
  spreadDot,
  type MenuFacts,
} from "../../src/lib/timeline/stationMenu";
import type { StationSpan } from "../../src/lib/timeline/stationMoves";

const home: Omit<MenuFacts, "station"> = { timesLocked: false, running: false, clock: true, canPlay: true };
const line: StationSpan = { startAbs: 600, endAbs: 660, startCol: 0, endCol: 0, startSlot: 0, endSlot: 0, turnMin: null };
const turned: StationSpan = { startAbs: 600, endAbs: 720, startCol: 0, endCol: 2, startSlot: 0, endSlot: 0, turnMin: 30 };
const limits = { min: 0, max: 10_000 };

describe("menuColumns (Q9, Q10, Q12, Q13, Q15, Q16)", () => {
  test("no grip; Delete last on every station's right column, a plan member's Dot too (V3.4 T70 Q1, Q2)", () => {
    const facts: Omit<MenuFacts, "station">[] = [home, { ...home, turned: true }, { ...home, timesLocked: true }, { ...home, running: true }];
    for (const f of facts) {
      for (const station of ["start", "end", "dot"] as const) {
        const right = menuColumns({ ...f, station }).right;
        expect(right[right.length - 1]).toBe("delete");
        expect(right).not.toContain("grip");
      }
    }
    expect(menuColumns({ ...home, station: "dot", timesLocked: true }).right).toEqual(["delete"]);
  });

  test("Home: the order of T64 Q15; play on an end and a Dot, never a start", () => {
    expect(menuColumns({ ...home, station: "start" })).toEqual({ left: ["up", "down", "now"], right: ["autoTurn", "delete"], greyed: [], pressed: [] });
    expect(menuColumns({ ...home, station: "end" })).toEqual({ left: ["up", "down", "play", "now"], right: ["autoTurn", "delete"], greyed: [], pressed: [] });
    expect(menuColumns({ ...home, station: "dot" })).toEqual({
      left: ["up", "down", "play", "now"],
      right: ["spread-up", "spread-down", "delete"],
      greyed: [],
      pressed: [],
    });
  });

  test("Straighten on a turned Line's start and end, a plan member's and a running end's too; never a Dot (T66 Q18, Q42)", () => {
    expect(menuColumns({ ...home, station: "start", turned: true }).right).toEqual(["straighten", "autoTurn", "delete"]);
    expect(menuColumns({ ...home, station: "end", turned: true, timesLocked: true }).right).toEqual(["straighten", "autoTurn", "delete"]);
    expect(menuColumns({ ...home, station: "end", turned: true, running: true }).right).toEqual(["straighten", "autoTurn", "delete"]);
    expect(menuColumns({ ...home, station: "dot", turned: true }).right).toEqual(["spread-up", "spread-down", "delete"]);
  });

  test("no play where Doing can't start; Now moves up", () => {
    expect(menuColumns({ ...home, station: "end", canPlay: false }).left).toEqual(["up", "down", "now"]);
  });

  test("a running Doing: its end shows pause alone, a plan member's too; its start keeps ▲ / ▼ and Now", () => {
    expect(menuColumns({ ...home, station: "end", running: true })).toEqual({ left: ["pause"], right: ["autoTurn", "delete"], greyed: [], pressed: [] });
    expect(menuColumns({ ...home, station: "end", running: true, timesLocked: true })).toEqual({ left: ["pause"], right: ["autoTurn", "delete"], greyed: [], pressed: [] });
    expect(menuColumns({ ...home, station: "start", running: true }).left).toEqual(["up", "down", "now"]);
  });

  test("a plan member: no left column, no Spread; a Line's stations keep Auto turn (columns only, T67 Q6)", () => {
    for (const station of ["start", "end"] as const) {
      expect(menuColumns({ ...home, station, timesLocked: true })).toEqual({ left: [], right: ["autoTurn", "delete"], greyed: [], pressed: [] });
    }
    expect(menuColumns({ ...home, station: "dot", timesLocked: true })).toEqual({ left: [], right: ["delete"], greyed: [], pressed: [] });
  });

  test("the sandbox: no clock, so no Now and no play / pause", () => {
    expect(menuColumns({ ...home, station: "dot", clock: false })).toEqual({
      left: ["up", "down"],
      right: ["spread-up", "spread-down", "delete"],
      greyed: [],
      pressed: [],
    });
  });
});

describe("the junction-mode toggle (Q27b, Q36, Q41, Q52, Q61, Q64)", () => {
  const off = { on: false, locked: false, nowBlocked: false };

  test("last on the left of a junction station; greyed when locked, even on a plan member", () => {
    expect(menuColumns({ ...home, station: "end", junction: off })).toEqual({
      left: ["up", "down", "play", "now", "junction"],
      right: ["autoTurn", "delete"],
      greyed: [],
      pressed: [],
    });
    expect(menuColumns({ ...home, station: "start", timesLocked: true, junction: { ...off, locked: true } })).toEqual({
      left: ["junction"],
      right: ["autoTurn", "delete"],
      greyed: ["junction"],
      pressed: [],
    });
  });

  test("on: pressed; play, Spread and Delete grey, and Now with a running start in it", () => {
    expect(menuColumns({ ...home, station: "dot", junction: { ...off, on: true } })).toMatchObject({
      greyed: ["play", "spread-up", "spread-down", "delete"],
      pressed: ["junction"],
    });
    expect(menuColumns({ ...home, station: "end", junction: { ...off, on: true, nowBlocked: true } }).greyed).toEqual(["play", "autoTurn", "delete", "now"]);
    // Straighten, Auto turn and Delete greyed with the mode on (T66 Q19, T67 Q6, T70 Q3).
    expect(menuColumns({ ...home, station: "start", turned: true, junction: { ...off, on: true } }).greyed).toEqual(["straighten", "autoTurn", "delete"]);
  });
});

describe("moveStation (Q13, Q19, Q20, Q22)", () => {
  test("▲ / ▼ move 1 minute, Shift 5", () => {
    expect([nudgeMinutes("up", false), nudgeMinutes("down", false), nudgeMinutes("up", true), nudgeMinutes("down", true)]).toEqual([-1, 1, -5, 5]);
    expect(moveStation(line, "start", 599, limits)).toEqual({ ...line, startAbs: 599 });
    expect(moveStation(line, "end", 665, limits)).toEqual({ ...line, endAbs: 665 });
  });

  test("a station reaching or crossing the other merges the Line into a Dot there, in the column that stayed", () => {
    expect(moveStation(turned, "start", 720, limits)).toEqual({ startAbs: 720, endAbs: 720, startCol: 2, endCol: 2, startSlot: 0, endSlot: 0, turnMin: null });
    expect(moveStation(turned, "end", 590, limits)).toEqual({ startAbs: 590, endAbs: 590, startCol: 0, endCol: 0, startSlot: 0, endSlot: 0, turnMin: null });
  });

  test("a Dot moves whole", () => {
    const dot = { ...line, endAbs: 600 };
    expect(moveStation(dot, "dot", 605, limits)).toEqual({ ...dot, startAbs: 605, endAbs: 605 });
  });

  test("a running Doing's start stops a minute before now and never merges", () => {
    const doing = { ...line, endAbs: 700 };
    expect(moveStation(doing, "start", 800, { ...limits, latestStart: 699 })).toEqual({ ...doing, startAbs: 699 });
  });

  test("a turned Line keeps its bend at its clock time (Q7); the clock's range holds", () => {
    expect(moveStation(turned, "start", 590, limits).turnMin).toBe(40);
    expect(moveStation(line, "start", -30, limits).startAbs).toBe(0);
  });
});

describe("spreadDot (Q29)", () => {
  const dot: StationSpan = { startAbs: 600, endAbs: 600, startCol: 3, endCol: 3, startSlot: 0, endSlot: 0, turnMin: null };
  test("a 10-minute Line ending (up) or starting (down) at the Dot, in its column", () => {
    expect(spreadDot(dot, "up", limits)).toEqual({ ...dot, startAbs: 590 });
    expect(spreadDot(dot, "down", limits)).toEqual({ ...dot, endAbs: 610 });
  });

  test("held inside the clock's range", () => {
    expect(spreadDot({ ...dot, startAbs: 4, endAbs: 4 }, "up", limits).startAbs).toBe(0);
  });
});

describe("Auto (T64 Q4)", () => {
  test("both menus unless their boxes overlap; a box is its taller column", () => {
    const h = menuHeight({ left: ["up", "down", "play", "now"], right: ["autoTurn", "delete"] });
    expect(h).toBe(96);
    expect(bothMenusFit({ y: 100, h }, { y: 196, h })).toBe(true);
    expect(bothMenusFit({ y: 100, h }, { y: 195, h })).toBe(false);
  });
});

describe("focus while both menus show (V3.4 T70 Q8–Q12)", () => {
  // A station at (100, 200) with a two-button left column and a three-button right one: 72px tall.
  const m = { x: 100, y: 200, left: ["up", "down"], right: ["straighten", "autoTurn", "delete"] };

  test("the hover box: both columns' outer edges, the full-size menu's height, the ring and gaps inside", () => {
    expect(inHoverBox(m, { x: 100, y: 200 })).toBe(true); // the ring
    expect(inHoverBox(m, { x: 108, y: 200 })).toBe(true); // the gap between ring and right column
    expect(inHoverBox(m, { x: 100 + 40, y: 200 + 36 })).toBe(true); // the right column's outer corner
    expect(inHoverBox(m, { x: 100 - 40, y: 200 - 36 })).toBe(true); // the left side, the taller column's height
    expect(inHoverBox(m, { x: 141, y: 200 })).toBe(false);
    expect(inHoverBox(m, { x: 100, y: 237 })).toBe(false);
  });

  test("an open delete's station, else the hovered one, else the selected one", () => {
    expect(focusedStation("end", null, null)).toBe("end");
    expect(focusedStation("end", "start", null)).toBe("start");
    expect(focusedStation("end", "start", "end")).toBe("end");
    expect(focusedStation("start", null, "end")).toBe("end");
  });
});

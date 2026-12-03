// Station looks in a band (V3.4 T69): rings, inset stops, small Dots, capsules, and the marks.
import { describe, expect, test } from "vitest";
import type { JunctionNode } from "../../../src/lib/timeline/junctionLayout";
import {
  crossingMarks,
  RING_R,
  slotsOf,
  STACK_STEP,
  stationMarks,
  stationShapes,
  STOP_R,
  type BandRun,
  type BandStation,
} from "../../../src/lib/timeline/canvasKit/stationLooks";

/** A station drawn at `x`; its stored slot from where it sits beside column 0's centre line (110). */
const at = (id: number, key: BandStation["key"], minutes: number, x: number, col = 0): BandStation => ({
  id,
  key,
  minutes,
  col,
  slot: Math.round((x - 110) / 9.5),
  x,
  y: minutes,
  colour: `#${id}`,
});
const run = (id: number, start: number, end: number, col = 0): BandRun => ({ id, col, start, end });
const node = (ids: number[], minutes: number, cx: number, joiningActive = false): JunctionNode => ({
  minutes,
  cx,
  lane: 0,
  ownerId: ids[0],
  localIds: new Set(ids),
  segments: [],
  joiningActive,
});

describe("stationShapes", () => {
  test("alone in its column: today's ring (Q38)", () => {
    const [shape] = stationShapes([at(1, "start", 600, 110)], [run(1, 600, 660)], []);
    expect(shape).toMatchObject({ look: "ring", x0: 110, r: RING_R });
  });

  test("another Line runs through its column at its minute: an inset stop; a Dot, a small ring (Q23, Q30, Q31)", () => {
    const runs = [run(1, 600, 660), run(2, 500, 700)];
    expect(stationShapes([at(1, "start", 600, 119.5)], runs, [])[0]).toMatchObject({ look: "stop", r: STOP_R });
    expect(stationShapes([at(3, "dot", 620, 100.5)], runs, [])[0]).toMatchObject({ look: "small" });
    // Touching only (its run ends at the station): still alone.
    expect(stationShapes([at(1, "start", 700, 110)], [run(2, 500, 700)], [])[0].look).toBe("ring");
    // A Line in another column never shares.
    expect(stationShapes([at(1, "start", 600, 110)], [run(2, 500, 700, 1)], [])[0].look).toBe("ring");
  });

  test("a junction on one slot keeps its ring alone, a stop when shared; across slots, one capsule (Q24, Q29, Q38)", () => {
    const pair = [at(1, "end", 720, 110), at(2, "start", 720, 110)];
    expect(stationShapes(pair, [run(1, 480, 720), run(2, 720, 780)], [node([1, 2], 720, 110)])).toMatchObject([
      { look: "ring", members: [{ key: "end" }, { key: "start" }] },
    ]);
    expect(stationShapes(pair, [run(1, 480, 720), run(2, 720, 780), run(3, 700, 760)], [node([1, 2], 720, 110)])[0].look).toBe("stop");
    const across = [at(1, "end", 780, 110), at(2, "start", 780, 110), at(3, "start", 780, 119.5)];
    expect(stationShapes(across, [], [node([1, 2, 3], 780, 110)])).toMatchObject([{ look: "capsule", x0: 110, x1: 119.5 }]);
  });

  test("a station easing into a join, drawn apart but stored in one slot, stays one ring: never a passing capsule (T65 Q92)", () => {
    const easing = [at(1, "end", 720, 110), { ...at(2, "start", 720, 117), slot: 0 }];
    expect(stationShapes(easing, [], [node([1, 2], 720, 110)])).toMatchObject([{ look: "ring", x0: 110 }]);
  });

  test("a capsule stacks a slot's stations, the ending one on top, and grows to hold them (Q67 f)", () => {
    const one = [at(1, "end", 780, 110), at(3, "start", 780, 119.5)];
    expect(stationShapes(one, [], [node([1, 3], 780, 110)])[0]).toMatchObject({ look: "capsule", h: RING_R });
    const two = [at(2, "start", 780, 110), at(1, "end", 780, 110), at(3, "start", 780, 119.5)];
    const [shape] = stationShapes(two, [], [node([1, 2, 3], 780, 110)]);
    expect(shape.h).toBe(RING_R + STACK_STEP / 2 + 3.5 + 2.5 - 6.25);
    expect(slotsOf(shape.members).map((g) => g.map((s) => `${s.id}:${s.key}`))).toEqual([["1:end", "2:start"], ["3:start"]]);
  });

  test("aiming into a junction keeps its look; the growing ring is at the one station aimed at (V3.4 T65 Q110)", () => {
    const junction = [at(1, "end", 720, 100.5), at(2, "end", 720, 119.5), at(3, "start", 722, 112)];
    const aiming = { ...node([1, 2, 3], 720, 110, true), aim: { movingId: 3, id: 2, minutes: 720 } };
    const [shape] = stationShapes(junction, [], [aiming]);
    expect(shape).toMatchObject({ look: "capsule", x0: 100.5, x1: 119.5, aim: { x: 119.5, y: 720 } });
    expect([...shape.ids].sort()).toEqual([1, 2, 3]); // the dragged one makes no mark on them
    // Its ring wears the aimed station and the dragged one, the ending colour on top (developer video 9).
    expect(shape.aim?.node.segments.map((g) => `${g.id}:${g.role}`)).toEqual(["2:end", "3:start"]);
    // The dragged station on another day: the ring wears the aimed one alone.
    const fromElsewhere = { ...aiming, aim: { movingId: 9, id: 2, minutes: 720 } };
    expect(stationShapes(junction.slice(0, 2), [], [fromElsewhere])[0].aim?.node.segments.map((g) => g.id)).toEqual([2]);
    const oneToOne = { ...node([1, 3], 720, 110, true), aim: { movingId: 3, id: 1, minutes: 720 } };
    expect(stationShapes([at(1, "end", 720, 100.5), at(3, "start", 722, 112)], [], [oneToOne])[0]).toMatchObject({ look: "ring", x0: 100.5 });
  });

  test("a join being aimed shows its ring at the junction, whatever the column (T62 B8)", () => {
    const shapes = stationShapes([at(1, "end", 720, 119.5), at(2, "start", 720, 110)], [run(3, 700, 760)], [node([2, 1], 720, 110, true)]);
    expect(shapes).toMatchObject([{ look: "ring", x0: 110 }]);
  });
});

describe("marks (Q48, Q49)", () => {
  const line = (id: number, x: number, y0: number, y1: number) => ({ id, pts: [{ x, y: y0 }, { x, y: y1 }] });

  test("a station of another activity over a Line's centre line marks it, centred on the contact", () => {
    const shapes = stationShapes([at(9, "dot", 650, 104)], [], []);
    const [mark] = stationMarks([line(1, 110, 600, 700)], shapes);
    expect(mark).toMatchObject({ id: 1, at: 50 });
    expect(mark.half).toBeCloseTo(Math.sqrt(RING_R * RING_R - 36) + 4, 5);
  });

  test("touching only the stroke's edge, or the Line's own station, never marks", () => {
    const stop = stationShapes([at(2, "start", 650, 119.5)], [run(1, 600, 700)], []);
    expect(stop[0].look).toBe("stop");
    expect(stationMarks([line(1, 110, 600, 700)], stop)).toEqual([]);
    expect(stationMarks([line(1, 110, 600, 700)], stationShapes([at(1, "start", 600, 110)], [], []))).toEqual([]);
  });

  test("a capsule over a Line it doesn't join marks it", () => {
    const across = [at(1, "end", 650, 100.5), at(2, "start", 650, 119.5)];
    const shapes = stationShapes(across, [], [node([1, 2], 650, 100.5)]);
    expect(stationMarks([line(3, 110, 600, 700)], shapes).map((m) => [m.id, m.at])).toEqual([[3, 50]]);
  });

  test("a crossing: Paper edges on the Line drawn over, a mark on the one under, centred on the crossing", () => {
    const under = { id: 1, pts: [{ x: 100, y: 0 }, { x: 120, y: 20 }] };
    const over = line(2, 110, 0, 20);
    const { edges, marks } = crossingMarks([under, over]);
    expect(edges.get(2)).toHaveLength(1);
    expect(marks).toHaveLength(1);
    expect(marks[0].id).toBe(1);
    expect(marks[0].at).toBeCloseTo(Math.hypot(10, 10), 5);
    expect(marks[0].half).toBeCloseTo(5 / Math.SQRT1_2 + 4, 5);
    expect(crossingMarks([line(1, 100, 0, 20), line(2, 110, 0, 20)])).toEqual({ edges: new Map(), marks: [] }); // side by side
  });
});

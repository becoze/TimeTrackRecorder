// The join picker's rules (V3.4 T65 Q31, Q31a, Q94, Q95, Q101, Q103) and its ghosts' paint (Q97,
// Q104, Q106).
import { beforeAll, describe, expect, test } from "vitest";
import { canPick, ghostPath, joinCandidates, type JoinRow } from "../../../src/lib/timeline/joinPicker";
import { ghostAt, paintGhostLines, paintGhostRings, pathLength } from "../../../src/lib/timeline/canvasKit/joinGhosts";
import { distanceToPath } from "../../../src/lib/timeline/linePath";
import type { Occupant } from "../../../src/lib/timeline/lineColumns";
import type { StationSpan } from "../../../src/lib/timeline/stationMoves";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());

const span = (startAbs: number, endAbs: number, col = 0, slot = 0): StationSpan => ({
  startAbs,
  endAbs,
  startCol: col,
  endCol: col,
  startSlot: slot,
  endSlot: slot,
  turnMin: null,
});
const row = (id: number, s: StationSpan, over: Partial<JoinRow> = {}): JoinRow => ({ id, span: s, topic: `T${id}`, running: false, inPlan: false, ...over });
const free = (): Occupant[] => [];
const offers = (cands: ReturnType<typeof joinCandidates>) => cands.map((c) => `${c.kind}:${c.id}:${c.station}:${c.amount}`);

describe("who may open it (Q31)", () => {
  test("not a station in a junction, not a plan member's, not a running Doing's end", () => {
    const r = row(1, span(600, 660));
    expect([canPick(r, "start", false), canPick(r, "start", true), canPick({ ...r, inPlan: true }, "end", false)]).toEqual([true, false, false]);
    expect([canPick({ ...r, running: true }, "end", false), canPick({ ...r, running: true }, "start", false)]).toEqual([false, true]);
  });
});

describe("the offers (Q94, Q103)", () => {
  // Clicked: row 1, 600–660 in column 0. Around it, in other columns.
  const me = row(1, span(600, 660));
  const rows = [
    me,
    row(2, span(500, 590, 1)), // ends 10 before my start: chain for my start
    row(3, span(450, 560, 2)), // ends 40 before; starts 150 before: same role for my start
    row(4, span(540, 570, 3)), // ends 30 before; starts 60 before
    row(5, span(100, 200, 4)), // ends 400 before: out of 6 hours
    row(6, span(700, 760, 1)), // starts 40 after my end: chain for my end; ends 100 after: same role
    row(7, span(580, 580, 5)), // a Dot 20 before: a chain for my start
  ];

  test("a start: the 3 nearest earlier ends (a Dot counts), the 2 nearest earlier starts; nearest first", () => {
    expect(offers(joinCandidates(me, "start", rows, free))).toEqual([
      "chain:2:end:-10",
      "chain:7:dot:-20",
      "chain:4:end:-30",
      "same:4:start:-60",
      "same:2:start:-100",
    ]);
  });

  test("an end: later starts, then later ends", () => {
    expect(offers(joinCandidates(me, "end", rows, free))).toEqual(["chain:6:start:40", "same:6:end:100"]);
  });

  test("a Dot: both ways; never its own row or a running Doing's end (Q31a)", () => {
    const dot = row(1, span(600, 600));
    const around = [dot, row(2, span(500, 590, 1)), row(3, span(610, 650, 2)), row(4, span(520, 640, 3), { running: true })];
    // Row 4 is a running Doing: its start may join, its end (now) never.
    expect(offers(joinCandidates(dot, "dot", around, free))).toEqual(["chain:2:end:-10", "chain:3:start:10", "same:3:end:50", "same:4:start:-80"]);
  });

  test("never a plan member's station, either station (V3.4 T74 Q20: join no means neither from nor to)", () => {
    const dot = row(1, span(600, 600));
    const around = [dot, row(2, span(500, 590, 1)), row(3, span(610, 650, 2), { inPlan: true })];
    expect(offers(joinCandidates(dot, "dot", around, free))).toEqual(["chain:2:end:-10", "same:2:start:-100"]);
  });
});

describe("where it lands (Q95)", () => {
  test("the partner's slot when its part is free there, else the nearest free one; no free slot, no offer", () => {
    const me = row(1, span(600, 660));
    const partner = row(2, span(500, 590, 1, 1));
    const [c] = joinCandidates(me, "start", [me, partner], free);
    expect([c.col, c.slot, c.after.startCol, c.after.startSlot, c.after.endCol]).toEqual([1, 1, 1, 1, 0]);
    const busy = (slots: number[]) => (): Occupant[] => slots.map((slot) => ({ col: 1, slot, start: 480, end: 700 }));
    expect(joinCandidates(me, "start", [me, partner], busy([1]))[0].slot).toBe(0);
    expect(joinCandidates(me, "start", [me, partner], busy([-1, 0, 1]))).toEqual([]);
  });
});

describe("a junction as a target (V3.4 T76 Q2 – Q6)", () => {
  // Clicked: row 1's start, 600 in column 0. A junction at 590 in column 1: row 2 ends there in the left slot, row 3 starts there in the right.
  const me = row(1, span(600, 660));
  const ending = row(2, span(500, 590, 1, -1));
  const starting = row(3, span(590, 700, 1, 1));
  const busy = (slots: number[]) => (): Occupant[] => slots.map((slot) => ({ col: 1, slot, start: 480, end: 700 }));

  test("one offer for the junction, a chain when a member has the other role; its members' own stations there not offered alone (Q3)", () => {
    const cands = joinCandidates(me, "start", [me, ending, starting], free);
    expect(offers(cands)).toEqual(["chain:2:end:-10", "same:2:start:-100"]);
    expect(cands[0].junction).toBeDefined();
    expect(cands[1].junction).toBeUndefined();
  });

  test("same role when no member has the other role (Q3)", () => {
    const two = [me, row(2, span(590, 700, 1, -1)), row(3, span(590, 650, 1, 1))];
    expect(offers(joinCandidates(me, "start", two, free))).toEqual(["same:2:start:-10"]);
  });

  test("only when every member may join: none with a plan member in it (Q4)", () => {
    const cands = joinCandidates(me, "start", [me, ending, { ...starting, inPlan: true }], free);
    expect(cands.filter((c) => c.junction)).toEqual([]);
    expect(offers(cands).filter((o) => o.endsWith(":-10"))).toEqual([]);
  });

  test("the landing slot: the centre when free, else the side it comes from, else the other; else no offer (Q5)", () => {
    const at = (rows: JoinRow[], others: () => Occupant[]) => joinCandidates(rows[0], "start", rows, others).find((c) => c.junction)?.slot;
    expect(at([me, ending, starting], free)).toBe(0);
    expect(at([me, ending, starting], busy([0]))).toBe(-1); // from the left
    const fromRight = row(1, span(600, 660, 2));
    expect(at([fromRight, ending, starting], busy([0]))).toBe(1); // from the right
    expect(at([me, ending, starting], busy([0, -1]))).toBe(1);
    expect(at([row(1, span(600, 660, 1, 1)), ending, starting], busy([0]))).toBe(1); // in its column: by its own slot
    expect(at([me, ending, starting], busy([-1, 0, 1]))).toBeUndefined();
  });

  test("the preview (Q6, Q11): the junction after the join, each slot's stack left to right, ending on top; null the joined station", () => {
    const centre = joinCandidates(me, "start", [me, ending, starting], free)[0];
    expect(centre.junction).toEqual({ stacks: [{ slot: -1, ids: [2] }, { slot: 0, ids: [null] }, { slot: 1, ids: [3] }], most: 1 });
    expect([centre.col, centre.after.startCol, centre.after.startSlot, centre.after.startAbs]).toEqual([1, 1, 0, 590]);
    // The centre taken: it shares the left slot with row 2's end, under it.
    const shared = joinCandidates(me, "start", [me, ending, starting], busy([0]))[0];
    expect(shared.junction).toEqual({ stacks: [{ slot: -1, ids: [2, null] }, { slot: 1, ids: [3] }], most: 2 });
  });
});

describe("the ghost (Q101)", () => {
  test("it turns into the candidate's column right beside the clicked station, then runs straight", () => {
    const up = ghostPath({ x: 100, y: 500 }, { x: 164, y: 300 });
    expect(up[0]).toEqual({ x: 100, y: 500 });
    expect(up[up.length - 1]).toEqual({ x: 164, y: 300 });
    expect(up.find((p) => p.x === 164)!.y).toBeGreaterThanOrEqual(500 - 64 - 24 - 1); // in the column within a turn and its corner
    const down = ghostPath({ x: 100, y: 300 }, { x: 36, y: 500 });
    expect(down.find((p) => p.x === 36)!.y).toBeLessThanOrEqual(300 + 64 + 24 + 1);
  });
});

describe("the ghosts' paint (Q97, Q104, Q106; as the T64 playground)", () => {
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 200 }];
  const ghost = (kind: "chain" | "same", over = {}) => ({ pts, kind, draw: 1, hover: 0, dim: 1, settle: 1, ...over });
  const ys = (log: string[]) => log.filter((l) => l.startsWith("lineTo(")).map((l) => Number(l.slice(7).split(",")[1].replace(")", "")));

  test("a chain ghost: a Line's width in Grey at 30%; a Grey ring over the station it joins once drawn out", () => {
    const { ctx, log } = recordingCtx();
    paintGhostLines(ctx, [ghost("chain")], 1, "#grey");
    expect(log).toContain("lineWidth=10");
    expect(log).toContain("globalAlpha=0.3");
    const rings = recordingCtx();
    paintGhostRings(rings.ctx, [ghost("chain"), ghost("chain", { draw: 0.5 })], 1, "#grey");
    expect(rings.log.filter((l) => l.startsWith("arc("))).toEqual(["arc(0,200,6.25,0,6.28)"]);
  });

  test("a same-role ghost: 4px at 15%; it draws out whole, then settles to 40px, fading to clear (Q108)", () => {
    const { ctx, log } = recordingCtx();
    paintGhostLines(ctx, [ghost("same")], 1, "#grey");
    expect(log).toContain("lineWidth=4");
    expect(ys(log)).toEqual([40, 44, 48, 52, 56]);
    const growing = recordingCtx();
    paintGhostLines(growing.ctx, [ghost("same", { draw: 0.8, settle: 0 })], 1, "#grey");
    expect(ys(growing.log)).toContain(160); // whole as far as it has drawn
    const settling = recordingCtx();
    paintGhostLines(settling.ctx, [ghost("same", { settle: 0.5 })], 1, "#grey");
    expect(settling.log).toContain("globalAlpha=0.08"); // its far part half faded
  });

  test("hovered: a darker stroke grows along it from the clicked station (both kinds); the others dim (Q104)", () => {
    const { ctx, log } = recordingCtx();
    paintGhostLines(ctx, [ghost("same", { hover: 0.5 }), ghost("chain", { dim: 0.7, draw: 0.5 })], 1, "#grey");
    expect(log).toContain("globalAlpha=0.25"); // the same-role hover stroke…
    expect(ys(log)).toContain(100); // …half grown along its whole length; the chain ghost half drawn out
    expect(log).toContain("globalAlpha=0.21"); // the chain ghost, 30% lighter
    const rings = recordingCtx();
    paintGhostRings(rings.ctx, [ghost("same", { hover: 1 })], 1, "#grey");
    expect(rings.log.filter((l) => l.startsWith("arc("))).toHaveLength(1); // a hovered same-role ghost shows where it joins
  });

  test("a junction offer (V3.4 T76 Q11 a): no ring; the junction as it will be, whole, over the old one; the joined station's dot Grey, stronger hovered", () => {
    const junction = { x0: -9.5, x1: 9.5, h: 6.75, slots: [{ x: -9.5, colours: ["#a"] }, { x: 0, colours: ["#paper"] }, { x: 9.5, colours: ["#b"] }], dot: { x: 0, y: 200 } };
    const run = (over = {}) => {
      const { ctx, log } = recordingCtx();
      paintGhostRings(ctx, [ghost("chain", { junction, ...over })], 1, "#grey", "#ink");
      return log;
    };
    const log = run();
    const arcs = log.filter((l) => l.startsWith("arc("));
    expect(arcs).not.toContain("arc(0,200,6.25,0,6.28)");
    expect(arcs.filter((l) => l.startsWith("arc(9.5,") || l.startsWith("arc(-9.5,"))).toHaveLength(10); // the edge's and the box's corners, the outer dots
    expect(log).toContain("strokeStyle=#ink"); // the junction's own outline
    // First a Paper edge as wide as today's ring, so nothing of the old junction shows round it (capture, 2026-12-11).
    expect(log.indexOf("lineWidth=9")).toBeGreaterThan(-1);
    expect(log.indexOf("lineWidth=9")).toBeLessThan(log.indexOf("strokeStyle=#ink"));
    expect(log.indexOf("fillStyle=#a")).toBeGreaterThan(log.indexOf("strokeStyle=#ink")); // its members' dots, restacked
    const grey = log.lastIndexOf("fillStyle=#grey");
    expect(log[grey - 1]).toBe("globalAlpha=0.55");
    expect(log[grey + 2]).toBe("arc(0,200,3.5,0,6.28)");
    const hovered = run({ hover: 1 });
    expect(hovered[hovered.lastIndexOf("fillStyle=#grey") - 1]).toBe("globalAlpha=1");
  });

  test("closed: nothing; a press finds the nearest ghost within its reach", () => {
    const quiet = recordingCtx();
    paintGhostLines(quiet.ctx, [ghost("chain")], 0, "#grey");
    paintGhostRings(quiet.ctx, [ghost("chain")], 0, "#grey");
    expect(quiet.log).toEqual([]);
    const paths = [{ pts, kind: "chain" as const }, { pts: [{ x: 40, y: 0 }, { x: 40, y: 200 }], kind: "same" as const }];
    expect([ghostAt(paths, { x: 6, y: 50 }, distanceToPath), ghostAt(paths, { x: 35, y: 50 }, distanceToPath), ghostAt(paths, { x: 20, y: 50 }, distanceToPath)]).toEqual([0, 1, -1]);
    expect(pathLength(pts)).toBe(200);
  });
});

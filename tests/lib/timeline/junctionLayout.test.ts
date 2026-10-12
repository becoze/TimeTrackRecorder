// Characterization: pins today's behaviour (V3.3 T31).
// layoutJunctions has cognitive complexity 74 (QA-S1c); the grid snapshot pins every branch before T43.
import { describe, expect, test } from "vitest";
import {
  findJoinSnapTarget,
  junctionOmitFlags,
  layoutJunctions,
  type JunctionLayoutResult,
  type JunctionSpanInput,
  type SoftJoinContext,
} from "../../../src/lib/timeline/junctionLayout";

const spine = (lane: number) => 100 + lane * 40;
const span = (id: number, start: number, end: number, lane = 0, colour = `#${id}${id}${id}`): JunctionSpanInput => ({
  id,
  start,
  end,
  colour,
  lane,
});

/** Stable, readable form (Sets → sorted arrays). */
function plain(r: JunctionLayoutResult) {
  return {
    nodes: r.nodes.map((n) => ({ ...n, localIds: [...n.localIds].sort((a, b) => a - b) })),
    bridges: r.bridges,
  };
}

describe("layoutJunctions: named cases", () => {
  test("Line end meets Line start on one spine → one two-colour node", () => {
    const r = plain(layoutJunctions([span(1, 0, 60), span(2, 60, 120)], spine));
    expect(r.bridges).toEqual([]);
    expect(r.nodes).toHaveLength(1);
    expect(r.nodes[0]).toMatchObject({ minutes: 60, cx: 100, lane: 0, localIds: [1, 2] });
    expect(r.nodes[0].segments.map((s) => s.id).sort()).toEqual([1, 2]);
  });

  test("far-apart endpoints never join", () => {
    expect(plain(layoutJunctions([span(1, 0, 60), span(2, 120, 180)], spine))).toEqual({ nodes: [], bridges: [] });
  });

  test("a single span has nothing to join", () => {
    expect(layoutJunctions([span(1, 0, 60)], spine)).toEqual({ nodes: [], bridges: [] });
  });

  test("Orange → Blue → Green stays two separate joins", () => {
    const r = plain(layoutJunctions([span(1, 0, 60), span(2, 60, 120), span(3, 120, 180)], spine));
    expect(r.nodes.map((n) => n.minutes).sort((a, b) => a - b)).toEqual([60, 120]);
  });
});

describe("layoutJunctions: grid snapshot", () => {
  type Case = { name: string; spans: JunctionSpanInput[]; soft: SoftJoinContext | null };
  const softs: (SoftJoinContext | null)[] = [null, { aoId: 2, moving: "start" }, { aoId: 2, moving: "both" }];
  // A is fixed at 0-60 on lane 0; B varies in start (exact, inside and outside the ±5 window), lane, shape and drag state.
  const pairCase = (bStart: number, bLane: number, bDot: boolean, soft: SoftJoinContext | null): Case => {
    const bEnd = bDot ? bStart : bStart + 60;
    const shape = bDot ? "dot" : String(bEnd);
    return {
      name: `A[0-60 L0] B[${bStart} ${shape} L${bLane}] soft=${soft?.moving ?? "none"}`,
      spans: [span(1, 0, 60), span(2, bStart, bEnd, bLane)],
      soft,
    };
  };
  const cases: Case[] = [60, 62, 64, 66, 70].flatMap((bStart) =>
    [0, 1].flatMap((bLane) => [false, true].flatMap((bDot) => softs.map((soft) => pairCase(bStart, bLane, bDot, soft)))),
  );
  cases.push({
    name: "three lanes meet at 60",
    spans: [span(1, 0, 60, 0), span(2, 60, 120, 1), span(3, 60, 60, 2)],
    soft: null,
  });
  cases.push({
    name: "short line (<5 min) requires an exact meet",
    spans: [span(1, 0, 3, 0), span(2, 4, 30, 0)],
    soft: { aoId: 2, moving: "start" },
  });

  test("every case", () => {
    expect(cases.map((c) => ({ case: c.name, ...plain(layoutJunctions(c.spans, spine, c.soft)) }))).toMatchSnapshot();
  });

  test("findJoinSnapTarget over the same grid", () => {
    expect(
      cases.filter((c) => c.soft).map((c) => ({ case: c.name, target: findJoinSnapTarget(c.spans, c.soft!) })),
    ).toMatchSnapshot();
  });
});

describe("junctionOmitFlags", () => {
  test("omits the disc a node replaces, unless the ring is far from this AO's spine", () => {
    const { nodes } = layoutJunctions([span(1, 0, 60), span(2, 60, 120)], spine);
    expect(junctionOmitFlags(1, 0, 60, nodes)).toEqual({ omitStart: false, omitEnd: true });
    expect(junctionOmitFlags(2, 60, 120, nodes)).toEqual({ omitStart: true, omitEnd: false });
    expect(junctionOmitFlags(2, 60, 120, nodes, 100 + 40)).toEqual({ omitStart: false, omitEnd: false });
  });
});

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

// V3.3 T43 Step 0: the branches the grid above doesn't reach, pinned before the refactor.
describe("layoutJunctions: T43 gap cases", () => {
  test("a lone Dot has one touch, so nothing to join", () => {
    expect(layoutJunctions([span(1, 30, 30)], spine)).toEqual({ nodes: [], bridges: [] });
  });

  const gapCases: { name: string; spans: JunctionSpanInput[]; soft: SoftJoinContext | null; spineFn?: (lane: number) => number }[] = [
    {
      name: "an end on lane 1 with starts on lanes 0 and 2 (equal distance: partner by id)",
      spans: [span(3, 0, 60, 1), span(2, 60, 120, 2), span(1, 60, 120, 0)],
      soft: null,
    },
    {
      name: "the higher-lane span listed first (bridge left/right swap)",
      spans: [span(2, 60, 120, 1), span(1, 0, 60, 0)],
      soft: null,
    },
    {
      name: "two bridges between the same lanes (second skipped)",
      spans: [span(1, 0, 60, 0), span(2, 60, 120, 1), span(3, 60, 60, 1)],
      soft: null,
    },
    {
      name: "two lanes at the same x (bridge under 1px skipped)",
      spans: [span(1, 0, 60, 0), span(2, 60, 120, 1)],
      soft: null,
      spineFn: () => 100,
    },
    {
      name: "two 5-min Lines stacked mid-drag (each end soft-joins the other's start)",
      spans: [span(1, 0, 5, 0), span(2, 0, 5, 0)],
      soft: { aoId: 2, moving: "both" },
    },
    {
      name: "one Line's start and end in one join (a dragged end and a Dot bridge them)",
      spans: [span(1, 100, 105, 0), span(2, 40, 105, 0), span(3, 105, 105, 0)],
      soft: { aoId: 2, moving: "end" },
    },
  ];

  test("every gap case", () => {
    expect(
      gapCases.map((c) => ({ case: c.name, ...plain(layoutJunctions(c.spans, c.spineFn ?? spine, c.soft)) })),
    ).toMatchSnapshot();
  });
});

describe("findJoinSnapTarget: T43 gap cases", () => {
  test("no endpoint of the dragged AO in the list → null", () => {
    expect(findJoinSnapTarget([span(1, 0, 60), span(2, 62, 120)], { aoId: 9, moving: "start" })).toBeNull();
  });

  test("two partners in reach → the nearer one wins, whatever the order", () => {
    const soft: SoftJoinContext = { aoId: 3, moving: "start" };
    const near = span(1, 0, 60);
    const far = span(2, 0, 57);
    const dragged = span(3, 61, 120);
    expect(findJoinSnapTarget([near, far, dragged], soft)).toEqual({ snapTo: 60, partnerId: 1, applyTo: "start" });
    expect(findJoinSnapTarget([far, near, dragged], soft)).toEqual({ snapTo: 60, partnerId: 1, applyTo: "start" });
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

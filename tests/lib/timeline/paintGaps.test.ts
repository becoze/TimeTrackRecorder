// Characterization (V3.3 T43 Step 0): the paint branches no other test reaches, pinned before the
// complexity refactor of paintAoBlock, paintJunctionNode and paintDoingCharge. Logs are exact.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { paintAoBlock, type PaintAoBlockOpts } from "../../../src/lib/timeline/canvasKit/paintBlock";
import { paintJunctionNode } from "../../../src/lib/timeline/canvasKit/paintJunction";
import { hasDoingCharge, paintDoingCharge } from "../../../src/lib/timeline/doingPaint/charge";
import type { JunctionNode } from "../../../src/lib/timeline/junctionLayout";
import { setSettingsReduceMotion } from "../../../src/lib/timeline/spring";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());

/** Method-call counts plus a hash of the whole log: exact, without a thousand-line snapshot. */
function digest(log: string[]) {
  const counts: Record<string, number> = {};
  for (const l of log) {
    const name = l.split(/[(=]/)[0];
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return { calls: log.length, counts, sha256: createHash("sha256").update(log.join("\n")).digest("hex") };
}

describe("paintAoBlock: T43 gap cases", () => {
  const base: PaintAoBlockOpts = {
    x: 60,
    y0: 100,
    y1: 200,
    isDot: false,
    fill: "#2b6cb0",
    topic: "Deep work",
    startLabel: "08:00",
    endLabel: "10:30",
    selected: false,
    labelMaxW: 120,
    c: { select: "#da291c", text: "#1d1c19", muted: "#6b675e" },
  };
  const paint = (patch: Partial<PaintAoBlockOpts>) => {
    const { ctx, log } = recordingCtx();
    paintAoBlock(ctx, { ...base, ...patch });
    return log;
  };

  test("Dot: disc omitted (joined), selected", () => {
    expect({
      omitted: paint({ isDot: true, y1: 100, omitStartDisc: true }),
      selected: paint({ isDot: true, y1: 100, selected: true }),
    }).toMatchSnapshot();
  });

  test("Line: Doing chrome replaces the rail", () => {
    const calls: unknown[] = [];
    const paintDoing: PaintAoBlockOpts["paintDoing"] = (args) => calls.push(args);
    const doing = paint({ paintDoing, omitEndDisc: true });
    expect({ calls, doing }).toMatchSnapshot(); // a ghost no longer paints here (V3.4 T78 Q5)
  });

  test("Line: a turned Doing hands its whole path to the Doing chrome (V3.4 T62)", () => {
    const calls: { rail?: unknown }[] = [];
    const rail = [{ x: 110, y: 40 }, { x: 110, y: 70 }, { x: 174, y: 90 }, { x: 174, y: 120 }];
    paint({ paintDoing: (args) => calls.push(args), rail });
    paint({ paintDoing: (args) => calls.push(args) });
    expect(calls.map((c) => c.rail)).toEqual([rail, undefined]);
  });

  test("Line selected: no ring on an open (past-midnight) end", () => {
    expect({
      both: paint({ selected: true }),
      openStart: paint({ selected: true, openStart: true }),
      openEnd: paint({ selected: true, openEnd: true }),
    }).toMatchSnapshot();
  });
});

describe("paintJunctionNode: T43 gap cases", () => {
  const node = (segments: JunctionNode["segments"]): JunctionNode => ({
    minutes: 60,
    cx: 110,
    lane: 0,
    ownerId: 1,
    localIds: new Set([1, 2]),
    segments,
    joiningActive: false,
  });
  const two: JunctionNode["segments"] = [
    { colour: "#ff0000", id: 1, role: "end" },
    { colour: "#0000ff", id: 2, role: "start" },
  ];
  const paint = (n: JunctionNode, scale?: number) => {
    const { ctx, log } = recordingCtx();
    paintJunctionNode(ctx, 110, 200, n, scale);
    return log;
  };

  test("no segments paints nothing", () => {
    expect(paint(node([]))).toEqual([]);
  });

  test("half/half at three scales; a missing colour falls back", () => {
    expect({
      halfHalf: digest(paint(node(two))),
      joining: digest(paint(node(two), 2)),
      tiny: digest(paint(node(two), 0.2)),
      noColours: digest(paint(node([{ id: 1, role: "end" } as never, { id: 2, role: "start" } as never]))),
    }).toMatchSnapshot();
  });
});

describe("paintDoingCharge: T43 gap cases", () => {
  const metrics = { dotR: 8, headR: 10, roundFrac: 0.28, lineW: 10, ringW: 3.5 };
  beforeAll(() => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    setSettingsReduceMotion(false);
  });

  const frame = (aoId: number, nowMs: number, patch: { sending?: boolean; y0?: number; y1?: number; colour?: string; wrap?: boolean } = {}) => {
    const { ctx, log } = recordingCtx();
    paintDoingCharge({
      ctx,
      aoId,
      colour: patch.colour ?? "#2b6cb0",
      cx: 110,
      y0: patch.y0 ?? 100,
      y1: patch.y1 ?? 400,
      wrapStart: patch.wrap ?? true,
      wrapEnd: patch.wrap ?? true,
      nowMs,
      metrics,
      sending: patch.sending ?? true,
    });
    return log;
  };

  test("Reduce motion on, or a rail under 4px: nothing painted, no state", () => {
    setSettingsReduceMotion(true);
    expect(frame(1, 0)).toEqual([]);
    setSettingsReduceMotion(false);
    expect(frame(2, 0, { y1: 102 })).toEqual([]);
    expect(hasDoingCharge(1) || hasDoingCharge(2)).toBe(false);
  });

  test("a charge over time: sending, trucks on both sides, then draining until the state is dropped", () => {
    const times = [0, 500, 1500, 3500, 7000, 9000, 12_000, 20_000];
    const sending = times.map((t) => ({ t, ...digest(frame(3, t)) }));
    const draining = [21_000, 25_000, 40_000, 60_000].map((t) => ({ t, ...digest(frame(3, t, { sending: false })) }));
    expect({ sending, draining, stateDropped: !hasDoingCharge(3) }).toMatchSnapshot();
  });

  test("an upward rail with a 3-digit colour and no wrapped ends", () => {
    const frames = [0, 1500, 8000].map((t) => ({ t, ...digest(frame(4, t, { y0: 400, y1: 100, colour: "#abc", wrap: false })) }));
    expect(frames).toMatchSnapshot();
  });
});

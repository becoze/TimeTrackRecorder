// A turned Line as painted (V3.4 T62, rule "Drawing"): the rail, its stations, junctions, the
// future wash and Doing (chrome, pulse, trucks) all follow the path; straight Lines are untouched.
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import type { CanvasEntry, LaneBand } from "../../../src/lib/timeline/canvasKit/bands";
import type { CanvasColours } from "../../../src/lib/timeline/canvasKit/colours";
import { laneSpineX } from "../../../src/lib/timeline/canvasKit/laneGeometry";
import { hitTestSpans } from "../../../src/lib/timeline/canvasKit/hitTest";
import type { HitSpan } from "../../../src/lib/timeline/canvasKit/types";
import { paintBandBodies, type BodyContext, type EntryGeom, type PaintFrame } from "../../../src/lib/timeline/canvasKit/paintPasses";
import { paintDoingChrome } from "../../../src/lib/timeline/doingPaint/chrome";
import { paintDoingCharge } from "../../../src/lib/timeline/doingPaint/charge";
import { cutPath, pathLength } from "../../../src/lib/timeline/doingPaint/path";
import { linePath, sliceY, xAtY, type Pt } from "../../../src/lib/timeline/linePath";
import { paintPlanEntry, type PlanEntry } from "../../../src/lib/timeline/planPaint";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());
afterAll(() => vi.unstubAllGlobals());

const c: CanvasColours = {
  bg: "bg",
  surface: "surface",
  border: "border",
  text: "text",
  muted: "muted",
  accent: "accent",
  select: "select",
  now: "now",
  ghost: "ghost",
  axisBg: "axisBg",
  preview: "preview",
  shadow: "shadow",
};
const metrics = { dotR: 8, headR: 10, roundFrac: 0.28, lineW: 10, ringW: 3.5 };
const X0 = laneSpineX(0);
const X2 = laneSpineX(2);

const frame = (ctx: CanvasRenderingContext2D): PaintFrame => ({
  ctx,
  cssW: 600,
  cssH: 1400,
  zoom: 100,
  vh: 300,
  dayH: 1440,
  hourH: 60,
  dayPick: false,
  showAxisText: true,
  axisLabelStep: 2,
  halfTicks: true,
  top: 0,
  c,
  yView: (abs) => abs,
});

function entry(id: number, startAbs: number, endAbs: number, cols: [number, number], dayStart = 0): CanvasEntry<null> {
  const startMinutes = Math.max(0, startAbs - dayStart);
  const endMinutes = Math.min(1440, endAbs - dayStart);
  return {
    id,
    uuid: `u${id}`,
    row: null,
    colour: "#4670F6",
    topic: `T${id}`,
    startAbs,
    endAbs,
    seg: {
      startMinutes,
      endMinutes,
      isDot: endAbs === startAbs,
      openTop: startAbs < dayStart,
      openBottom: endAbs > dayStart + 1440,
      labelled: true,
    },
    startCol: cols[0],
    endCol: cols[1],
    startSlot: 0,
    endSlot: 0,
    turnMin: null,
    endHitR: 14,
  };
}

const bandOf = (entries: CanvasEntry<null>[], dayStartAbs = 0): LaneBand<null> => ({
  days: [],
  dayStartAbs,
  entries,
  ownsJunction: (m) => m >= 0 && m < 1440,
  yAt: (m) => m + dayStartAbs, // one px a minute, continuous across days
});

function bodies(entries: CanvasEntry<null>[], lanes: Map<number, number>, opts: { dayStart?: number; selected?: number } = {}) {
  const { ctx, log } = recordingCtx();
  const geoms = new Map<number, EntryGeom>();
  const bc: BodyContext<null> = {
    lanes,
    displayedX: () => null, // at their columns (no motion in these tests)
    joinScale: () => 1,
    softJoin: null,
    selectedId: opts.selected ?? null,
    showHandles: () => false,
    stamp: (abs) => `t${abs}`,
    hooks: { afterEntry: (_f, en, geom) => geoms.set(en.id, geom) },
  };
  paintBandBodies(frame(ctx), bandOf(entries, opts.dayStart ?? 0), bc);
  return { log, geoms };
}

/** Centres of every full circle drawn (`arc(x,y,r,0,2π)`). */
const circles = (log: string[]) =>
  log.filter((l) => l.startsWith("arc(")).map((l) => l.slice(4, -1).split(",").slice(0, 2).map(Number));

describe("the band pass", () => {
  test("a turned Line: rail along its path, start ring in its start column, end ring in its end column", () => {
    const { log, geoms } = bodies([entry(1, 600, 900, [0, 2])], new Map([[1, 0]]));
    const rail = geoms.get(1)?.rail as Pt[];
    expect(rail[0]).toEqual({ x: X0, y: 600 });
    expect(rail[rail.length - 1]).toEqual({ x: X2, y: 900 });
    expect(log.filter((l) => l.startsWith("lineTo(")).length).toBeGreaterThan(10); // the bend, sampled
    expect(circles(log)).toEqual(expect.arrayContaining([[X0, 600], [X2, 900]]));
  });

  test("selected: the select rings sit at each station's own column", () => {
    const { log } = bodies([entry(1, 600, 900, [0, 2])], new Map([[1, 0]]), { selected: 1 });
    const rings = log.filter((l) => l.startsWith("arc(") && l.includes(`,${8 + 3.5},`));
    expect(rings.map((l) => l.slice(4).split(",").slice(0, 2).map(Number))).toEqual([[X0, 600], [X2, 900]]);
  });

  test("a straight Line has no path and paints as before", () => {
    const { geoms, log } = bodies([entry(1, 600, 900, [1, 1])], new Map([[1, 1]]));
    expect(geoms.get(1)?.rail).toBeUndefined();
    expect(log).toContain(`moveTo(${laneSpineX(1)},600)`);
    expect(log).toContain(`lineTo(${laneSpineX(1)},900)`);
  });

  test("a join at a turned Line's end sits in its end column, and the end ring gives way to it", () => {
    // A turns from 0 to 2 and ends at 900, where B starts in column 2.
    const { log } = bodies([entry(1, 600, 900, [0, 2]), entry(2, 900, 1000, [2, 2])], new Map([[1, 0], [2, 2]]));
    const at900 = circles(log).filter(([, y]) => y === 900);
    expect(at900.every(([x]) => x === X2)).toBe(true);
    expect(at900.length).toBeGreaterThan(0);
  });

  test("overnight: the next day strokes the whole path clipped to its own part, so the halves meet flush", () => {
    // 22:00 → 03:00 next day, turning 0 → 2; the band of the next day starts at 1440.
    const { log } = bodies([entry(1, 1320, 1620, [0, 2], 1440)], new Map([[1, 2]]), { dayStart: 1440 });
    expect(log).toContain("rect(-100000,1440,200000,180)"); // its day's part: midnight to 03:00
    expect(log).toContain(`moveTo(${X0},1320)`); // the path from its start, cut by the clip
  });
});

describe("Doing on a turned Line", () => {
  const rail = linePath({ x: X0, y: 100 }, { x: X2, y: 400 }, 250).points;

  test("chrome: start ring at the start column, the head at the end column, the rail faded into it", () => {
    const { ctx, log } = recordingCtx();
    paintDoingChrome({ ctx, colour: "#a66ff0", cx: X0, y0: 100, y1: 400, paintStart: true, paintEnd: true, selected: true, selectedAccent: "select", shadowColour: "shadow", alphaMul: 1, metrics, rail });
    expect(circles(log)).toEqual(expect.arrayContaining([[X0, 100]]));
    expect(log.filter((l) => l.startsWith("lineTo(") && l.includes(`${X2},`)).length).toBeGreaterThan(0); // the head's outline
    expect(log).toContain("clip(evenodd)"); // through the joint, on the rail's outline
  });

  test("chrome without the head: the slice of the path, stroked", () => {
    const { ctx, log } = recordingCtx();
    paintDoingChrome({ ctx, colour: "#a66ff0", cx: X0, y0: 100, y1: 300, paintStart: false, paintEnd: false, selected: false, selectedAccent: "select", shadowColour: "shadow", alphaMul: 1, metrics, rail });
    expect(log.filter((l) => l.startsWith("lineTo(")).length).toBeGreaterThan(5);
    expect(log).not.toContain("clip(evenodd)");
  });

  test("pulse and trucks run along the path, not straight down", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const xs = new Set<number>();
    for (let t = 0; t <= 20_000; t += 250) {
      const { ctx, log } = recordingCtx();
      paintDoingCharge({ ctx, aoId: 71, colour: "#a66ff0", cx: X0, y0: 100, y1: 400, wrapStart: true, wrapEnd: true, nowMs: t, metrics, sending: true, rail });
      for (const l of log) if (l.startsWith("translate(")) xs.add(Math.round(Number(l.slice(10).split(",")[0])));
    }
    vi.restoreAllMocks();
    // trucks ride both columns and the bend between them
    expect([...xs].some((x) => x < X0 + 20)).toBe(true);
    expect([...xs].some((x) => x > X2 - 20)).toBe(true);
  });
});

describe("the future wash of a turned Line", () => {
  const rail = linePath({ x: X0, y: 100 }, { x: X2, y: 400 }, 250).points;
  const plan = (patch: Partial<PlanEntry>): PlanEntry => ({
    spine: X0,
    rail,
    drawY0: 100,
    drawY1: 400,
    isDot: false,
    discAtStart: true,
    discAtEnd: true,
    startAbs: 600,
    endAbs: 900,
    nowAbs: 500,
    yNow: 50,
    colour: "#000000",
    selected: true,
    selectAccent: "select",
    shadowColour: "shadow",
    metrics,
    ...patch,
  });

  test("all in the future: washed along the path, rings at both stations", () => {
    const { ctx, log } = recordingCtx();
    expect(paintPlanEntry(ctx, plan({}))).toBeNull();
    expect(log.filter((l) => l.startsWith("lineTo(")).length).toBeGreaterThan(10);
    expect(circles(log)).toEqual(expect.arrayContaining([[X0, 100], [X2, 400]]));
  });

  test("across now: the elapsed part is Doing on the path, the rest washed", () => {
    const { ctx, log } = recordingCtx();
    const wrap = paintPlanEntry(ctx, plan({ startAbs: 600, endAbs: 900, nowAbs: 750, yNow: 250 }));
    expect(wrap).toEqual({ wrapStart: true, wrapEnd: true });
    expect(log).toContain("clip(evenodd)");
  });
});

describe("path helpers", () => {
  const pts: Pt[] = [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 200 }, { x: 100, y: 300 }];

  test("xAtY: on the path, held at the ends", () => {
    expect(xAtY(pts, -5)).toBe(0);
    expect(xAtY(pts, 150)).toBe(50);
    expect(xAtY(pts, 400)).toBe(100);
    expect(xAtY([{ x: 0, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 20 }], 10)).toBe(0); // flat: its first point
  });

  test("sliceY: the part between two Ys, top first", () => {
    expect(sliceY(pts, 250, 50)).toEqual([{ x: 0, y: 50 }, { x: 0, y: 100 }, { x: 100, y: 200 }, { x: 100, y: 250 }]);
  });

  test("cutPath: the stretch between two distances along the path", () => {
    const cut = cutPath(pts, 50, 100 + Math.SQRT2 * 100 + 50);
    expect(cut[0]).toEqual({ x: 0, y: 50 });
    expect(cut[cut.length - 1].x).toBeCloseTo(100);
    expect(cut[cut.length - 1].y).toBeCloseTo(250);
    expect(pathLength(cut)).toBeCloseTo(50 + Math.SQRT2 * 100 + 50);
  });
});

describe("clicking a turned Line (Q32)", () => {
  const rail = linePath({ x: X0, y: 100 }, { x: X2, y: 400 }, 250).points;
  const span = (patch: Partial<HitSpan> = {}): HitSpan => ({
    id: 1,
    isDot: false,
    spineX: X0,
    y0: 100,
    y1: 400,
    bodyTop: 100,
    bodyBot: 400,
    topic: "T",
    endHitR: 14,
    startMinutes: 100,
    endMinutes: 400,
    rail,
    ...patch,
  });
  const hit = (x: number, y: number, spans = [span()]) => hitTestSpans(x, y, spans, { showExpand: () => false });

  test("each station is hit in its own column", () => {
    expect(hit(X0, 100)).toEqual({ id: 1, zone: "endpoint-start" });
    expect(hit(X2, 400)).toEqual({ id: 1, zone: "endpoint-end" });
    expect(hit(X0, 400)).toBeNull(); // nothing there: the end is two columns over
  });

  test("the bend is hit like any part, at today's width measured square to the path", () => {
    const mid = { x: xAtY(rail, 250), y: 250 };
    expect(hit(mid.x, mid.y)).toEqual({ id: 1, zone: "body" });
    // 24 px across a 45° diagonal is 17 px square to it: inside the 18 px band, where an across-only test would miss
    expect(hit(mid.x + 24, mid.y)).toEqual({ id: 1, zone: "body" });
    expect(hit(mid.x + 40, mid.y)).toBeNull(); // 28 px square to it: out
  });

  test("where two Lines cross, the later start (painted on top) wins", () => {
    const straight = span({ id: 2, rail: undefined, spineX: laneSpineX(1), startMinutes: 150, y0: 150, bodyTop: 150 });
    const crossing = { x: laneSpineX(1), y: 250 };
    expect(xAtY(rail, 250)).toBeCloseTo(crossing.x, 0);
    expect(hit(crossing.x, crossing.y, [span(), straight])).toEqual({ id: 2, zone: "body" });
  });
});

describe("a turned Line's label (B5)", () => {
  /** X of the first fillText (the topic). */
  const topicX = (log: string[]) => Number(log.find((l) => l.startsWith("fillText(T1,"))?.split(",")[1]);

  test("a bend right under the label: the label moves clear of the path, beside the start's top", () => {
    // 30 minutes across two columns: the diagonal runs through where the label would sit.
    const { log } = bodies([entry(1, 600, 630, [0, 2])], new Map([[1, 0]]));
    expect(topicX(log)).toBeGreaterThanOrEqual(X2 + 8 + 8);
  });

  test("a straight start leg keeps its label beside the start column", () => {
    const { log } = bodies([entry(1, 600, 900, [0, 2])], new Map([[1, 0]]));
    expect(topicX(log)).toBe(X0 + 8 + 8);
  });

  test("the label's hit area moves with it", () => {
    const span: HitSpan = {
      id: 1, isDot: false, spineX: X0, y0: 600, y1: 630, bodyTop: 600, bodyBot: 630, topic: "T1", endHitR: 14,
      startMinutes: 600, endMinutes: 630, rail: linePath({ x: X0, y: 600 }, { x: X2, y: 630 }, 615).points, labelSpineX: X2,
    };
    expect(hitTestSpans(X2 + 30, 604, [span], { showExpand: () => false })).toEqual({ id: 1, zone: "body" });
  });
});

// Canvas paint passes shared by Home and Group (V3.3 T41). Pins what each pass draws.
import { beforeAll, describe, expect, test } from "vitest";
import type { CanvasEntry, LaneBand } from "../../../src/lib/timeline/canvasKit/bands";
import type { CanvasColours } from "../../../src/lib/timeline/canvasKit/colours";
import { laneSpineX } from "../../../src/lib/timeline/canvasKit/laneGeometry";
import {
  paintAxisBorder,
  paintBandBodies,
  paintDrawGhost,
  paintGrid,
  paintManipIndicator,
  paintPrecision,
  paintPrecisionCue,
  type BodyContext,
  type GridLine,
  type GridStyle,
  type PaintFrame,
} from "../../../src/lib/timeline/canvasKit/paintPasses";
import type { ManipState, PrecisionState } from "../../../src/lib/timeline/canvasKit/types";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());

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

function frameOf(ctx: CanvasRenderingContext2D, patch: Partial<PaintFrame> = {}): PaintFrame {
  return {
    ctx,
    cssW: 400,
    cssH: 300,
    zoom: 100,
    vh: 300,
    dayH: 1200,
    hourH: 50,
    dayPick: false,
    showAxisText: true,
    axisLabelStep: 2,
    halfTicks: true,
    top: 0,
    c,
    yView: (abs) => abs,
    ...patch,
  };
}

const texts = (log: string[]) => log.filter((l) => l.startsWith("fillText(")).map((l) => l.slice(9).split(",")[0]);

const MAJOR: GridLine = { stroke: "border", alpha: 0.95, width: 1.25, dash: [] };
const MINOR: GridLine = { stroke: "ghost", alpha: 0.55, width: 1, dash: [3, 5] };

function gridStyle(patch: Partial<GridStyle> = {}): GridStyle {
  return {
    labelKey: (d, h) => `${d}|${h}`,
    labelText: (_d, h) => `${h}h`,
    hourLine: (_f, _d, h) => (h % 6 === 0 ? MAJOR : MINOR),
    dayBottomWidth: () => 1.75,
    ...patch,
  };
}

const shown = () => ({ opacity: 1, dy: 0 });

describe("paintGrid", () => {
  test("labels, hour lines and half ticks for the hours in view; the day stamp at 00:00; the day boundary", () => {
    const { ctx, log } = recordingCtx();
    const stamps: [number, number][] = [];
    const style = gridStyle({ dayStamp: (_f, d, y) => stamps.push([d, y]) });
    paintGrid(frameOf(ctx), [{ index: 3, top: 0 }], style, shown);
    // Hours 0–6 are within 24 px of the 300 px view; even ones (step 2) are labelled.
    expect(texts(log)).toEqual(["0h", "2h", "4h", "6h"]);
    expect(stamps).toEqual([[3, 0]]);
    expect(log.filter((l) => l.startsWith("moveTo(68,"))).toHaveLength(7);
    expect(log.filter((l) => l.startsWith("moveTo(76,"))).toHaveLength(6); // half ticks, 00:30–05:30
    expect(log).toContain("moveTo(0,1200)");
    expect(log).toMatchSnapshot();
  });

  test("a null line skips the line and its half tick; a hidden load-in slot skips the label", () => {
    const { ctx, log } = recordingCtx();
    const style = gridStyle({ hourLine: (_f, _d, h) => (h % 6 === 0 ? MAJOR : null) });
    paintGrid(frameOf(ctx), [{ index: 3, top: 0 }], style, (key) => (key === "3|2" ? { opacity: 0, dy: -6 } : shown()));
    expect(texts(log)).toEqual(["0h", "4h", "6h"]);
    expect(log.filter((l) => l.startsWith("moveTo(68,"))).toHaveLength(2); // 00:00 and 06:00
    expect(log.filter((l) => l.startsWith("moveTo(76,"))).toHaveLength(1); // 00:30 only
  });
});

const entry = (id: number, startAbs: number, endAbs: number, patch: Partial<CanvasEntry<null>> = {}): CanvasEntry<null> => ({
  id,
  uuid: `u${id}`,
  row: null,
  colour: "#4670F6",
  topic: `T${id}`,
  startAbs,
  endAbs,
  seg: {
    startMinutes: startAbs,
    endMinutes: endAbs,
    isDot: endAbs === startAbs,
    openTop: false,
    openBottom: false,
    labelled: true,
  },
  startCol: null,
  endCol: null,
  turnMin: null,
  endHitR: 14,
  ...patch,
});

function bandOf(entries: CanvasEntry<null>[], ownsJunction: (m: number) => boolean = () => true): LaneBand<null> {
  return { days: [], dayStartAbs: 0, entries, ownsJunction, yAt: (m) => m };
}

function bodyContext(lanes: Map<number, number>, calls: string[], patch: Partial<BodyContext<null>> = {}): BodyContext<null> {
  return {
    lanes,
    spineX: (_id, lane) => laneSpineX(lane),
    joinScale: () => 1,
    softJoin: null,
    selectedId: null,
    showHandles: (id) => id === 4,
    stamp: (abs) => `t${abs}`,
    hooks: {
      afterEntry: (_f, en, geom) => calls.push(`after:${en.id}@${geom.spine}`),
      nodeColours: (node) => {
        calls.push(`node:${node.minutes}`);
        return node;
      },
    },
    ...patch,
  };
}

describe("paintBandBodies", () => {
  // A and B meet at 540 (a junction); C overlaps both in lane 1; D is a Dot (handles shown).
  const entries = [entry(1, 480, 540), entry(2, 540, 600), entry(3, 510, 570), entry(4, 700, 700)];
  const lanes = new Map([
    [1, 0],
    [2, 0],
    [3, 1],
    [4, 0],
  ]);

  test("bridges, then each activity with its hook and handles, then the junction nodes", () => {
    const { ctx, log } = recordingCtx();
    const calls: string[] = [];
    paintBandBodies(frameOf(ctx), bandOf(entries), bodyContext(lanes, calls));
    expect(calls).toEqual(["after:1@110", "after:2@110", "after:3@174", "after:4@110", "node:540"]);
    expect(texts(log)).toContain("T3");
    expect(log).toMatchSnapshot();
  });

  test("a junction outside the band is not painted by it", () => {
    const { ctx } = recordingCtx();
    const calls: string[] = [];
    paintBandBodies(frameOf(ctx), bandOf(entries, (m) => m !== 540), bodyContext(lanes, calls));
    expect(calls.filter((c) => c.startsWith("node:"))).toEqual([]);
  });

  test("an unlabelled segment gets no topic; an entry without a lane is skipped", () => {
    const { ctx, log } = recordingCtx();
    const calls: string[] = [];
    const split = entry(5, 300, 360, { seg: { ...entry(5, 300, 360).seg, labelled: false } });
    paintBandBodies(frameOf(ctx), bandOf([split, entry(6, 900, 960)]), bodyContext(new Map([[5, 0]]), calls));
    expect(texts(log)).not.toContain("T5");
    expect(calls).toEqual(["after:5@110"]);
  });
});

const manip = (patch: Partial<ManipState>): ManipState => ({
  id: 1,
  mode: "move",
  keepDoing: false,
  originStartAbs: 600,
  originEndAbs: 660,
  pointerOriginAbs: 620,
  previewStartAbs: 600,
  previewEndAbs: 660,
  originLane: 0,
  previewLane: 0,
  previewSpineX: null,
  moved: true,
  laneMoved: false,
  ...patch,
});

describe("live chrome", () => {
  const stamp = (abs: number) => `t${abs}`;

  test("manip indicator: the moving end, or the whole range for a move", () => {
    const labelFor = (mode: ManipState["mode"]) => {
      const { ctx, log } = recordingCtx();
      paintManipIndicator(frameOf(ctx), manip({ mode }), 110, stamp, 5);
      return texts(log);
    };
    expect(labelFor("resize-start")).toEqual(["t600"]);
    expect(labelFor("dot")).toEqual(["t600"]);
    expect(labelFor("resize-end")).toEqual(["t660"]);
    expect(labelFor("move")).toEqual(["t600 – t660"]);
  });

  test("draw ghost: a Dot shows one time, a Line its range, snapped to the zoom's unit (T60)", () => {
    const label = (startAbs: number, endAbs: number, step: number) => {
      const { ctx, log } = recordingCtx();
      paintDrawGhost(frameOf(ctx), { startAbs, endAbs, spineX: 110 }, stamp, step);
      return texts(log).slice(-1);
    };
    expect(label(602, 602, 5)).toEqual(["t600"]);
    expect(label(662, 601, 5)).toEqual(["t600 – t660"]);
    expect(label(602.4, 602.4, 1)).toEqual(["t602"]);
    expect(label(662, 601, 1)).toEqual(["t601 – t662"]);
  });

  test("precision: start disc once committed, dashed line only while holding the end", () => {
    const draw = (p: Partial<PrecisionState>) => {
      const { ctx, log } = recordingCtx();
      paintPrecision(frameOf(ctx), { phase: "idle", startAbs: 600, ghostAbs: 660, startSpineX: 110, ...p }, 120, stamp);
      return log;
    };
    const holdingEnd = draw({ phase: "holding_end" });
    expect(texts(holdingEnd)).toEqual(["Start t600", "t660"]);
    expect(holdingEnd).toContain("setLineDash([4,4])");
    expect(texts(draw({ phase: "start_committed" }))).toEqual(["Start t600"]);
    const holdingStart = draw({ phase: "holding_start", startAbs: null });
    expect(texts(holdingStart)).toEqual(["t660"]);
    expect(holdingStart).not.toContain("setLineDash([4,4])");
  });

  test("precision cue text per phase; the axis border", () => {
    const { ctx, log } = recordingCtx();
    paintPrecisionCue(frameOf(ctx), "start_committed");
    paintAxisBorder(frameOf(ctx));
    expect(texts(log)).toEqual(["Precision · click-hold to place end · Esc cancel"]);
    expect(log).toContain("moveTo(68.5,0)");
  });
});

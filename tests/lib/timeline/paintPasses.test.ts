// Canvas paint passes shared by Home and Group (V3.3 T41). Pins what each pass draws.
import { beforeAll, describe, expect, test } from "vitest";
import type { CanvasEntry, LaneBand } from "../../../src/lib/timeline/canvasKit/bands";
import type { CanvasColours } from "../../../src/lib/timeline/canvasKit/colours";
import {
  paintAxisBorder,
  paintBandBodies,
  paintDrawGhost,
  paintGrid,
  paintManipIndicator,
  paintPrecisionCue,
  type BodyContext,
  type GridLine,
  type GridStyle,
  type PaintFrame,
} from "../../../src/lib/timeline/canvasKit/paintPasses";
import type { ManipState } from "../../../src/lib/timeline/canvasKit/types";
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
  startSlot: 0,
  endSlot: 0,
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
    displayedX: () => null, // at their columns (no motion in these tests)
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

  test("a junction, its Lines and their labels follow the same stations afresh each frame", () => {
    const first = entry(1, 480, 540, { startCol: 0, endCol: 0 });
    const second = entry(2, 540, 600, { startCol: 2, endCol: 2 });
    const band = bandOf([first, second, entry(3, 480, 510), entry(4, 560, 580)]);
    const reads: number[] = [];
    const looks: (number | undefined)[][] = [];
    let x = 110;
    const bc = bodyContext(new Map([[1, 0], [2, 0], [3, 1]]), [], {
      columnsOf: (en) => (en === second ? first : en), // second has a pending drop beside first
      presence: (id) => (id === 3 ? 0 : null),
      displayedX(id) {
        reads.push(id);
        if (id === 3) return null; // entering in the packed column
        const at = id === 4 ? 210 : x; // no lane for 4, but it still limits the second label
        return { startX: at, endX: at, labelX: id === 1 ? 4 : 0 };
      },
      onLook: ({ id, pts, label }) => looks.push([id, pts[0].x, label?.x, label?.room]),
    });
    const paint = (position: number) => {
      x = position;
      const { ctx, log } = recordingCtx();
      paintBandBodies(frameOf(ctx), band, bc);
      expect(log).toContain("clip(evenodd)"); // the joined ring
      expect(log.some((op) => op.startsWith(`arc(${x},540,`))).toBe(true);
      return looks.splice(0);
    };
    expect(paint(110)).toEqual([[1, 110, 130, 34], [2, 110, 126, 74], [3, 174, 190, 198]]);
    expect(paint(120)).toEqual([[1, 120, 140, 24], [2, 120, 136, 64], [3, 174, 190, 198]]);
    expect(reads).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
  });

  test("a Dot shows its topic once, a Line shows its topic from 18 px and its times from 34 px", () => {
    const { ctx, log } = recordingCtx();
    // This band draws one pixel per minute.
    const rows = [entry(1, 20, 20), entry(2, 60, 77), entry(3, 110, 128), entry(4, 160, 193), entry(5, 220, 254)];
    paintBandBodies(frameOf(ctx), bandOf(rows), bodyContext(new Map(rows.map((row) => [row.id, 0])), []));
    expect(texts(log)).toEqual(["T1", "T3", "T4", "T5", "t220 – t254"]);
  });

  test("a narrow column wraps the topic above the time range", () => {
    const { ctx, log } = recordingCtx();
    const line = entry(1, 60, 180, { topic: "Morning review" });
    paintBandBodies(frameOf(ctx, { cssW: 210 }), bandOf([line]), bodyContext(new Map([[1, 0]]), []));
    expect(texts(log)).toEqual(["Morning", "review", "t60 – t180"]);
  });

  test("a Line without a colour uses the accent for its rail and both station rings", () => {
    const { ctx, log } = recordingCtx();
    const line = entry(1, 60, 180, { colour: "" });
    paintBandBodies(frameOf(ctx), bandOf([line]), bodyContext(new Map([[1, 0]]), []));
    expect(log.filter((op) => op === "strokeStyle=accent")).toHaveLength(3);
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

// V3.4 T69: several Lines in a column, side by side in slots; stops, capsules, marks, crossings, labels.
describe("paintBandBodies: sub-lanes (V3.4 T69)", () => {
  const at = (id: number, start: number, end: number, cols: [number, number], slots: [number, number], topic = `T${id}`) =>
    entry(id, start, end, { topic, startCol: cols[0], endCol: cols[1], startSlot: slots[0], endSlot: slots[1] });
  const scene = [
    at(1, 480, 720, [0, 0], [0, 0], "Deep work"), // A: column 0, centre
    at(2, 570, 630, [0, 0], [1, 1], "Build watch"), // beside A: its stations are inset stops
    at(3, 600, 600, [0, 0], [-1, -1], "Call"), // a Dot beside A: a small ring
    at(4, 720, 780, [0, 0], [0, 0], "Lunch"), // joins A at 12:00 on one slot, alone: today's ring
    at(5, 840, 900, [1, 1], [-1, -1], "Sync"), // ends where Follow-up starts, a slot apart...
    at(6, 900, 960, [1, 1], [1, 1], "Follow-up"), // ...one capsule, over Focus
    at(7, 850, 950, [1, 1], [0, 0], "Focus"),
    at(8, 1000, 1100, [2, 2], [1, -1], "Walk"), // crosses under Admin
    at(9, 990, 1110, [2, 2], [0, 0], "Admin"),
  ];
  const lanes = new Map(scene.map((e) => [e.id, e.startCol ?? 0]));
  const paint = (patch: Partial<BodyContext<null>> = {}) => {
    const { ctx, log } = recordingCtx();
    paintBandBodies(frameOf(ctx, { cssW: 600 }), bandOf(scene), bodyContext(lanes, [], patch));
    return log;
  };
  const arcs = (log: string[], r: number) => log.filter((l) => l.startsWith("arc(") && l.split(",")[2] === String(r));

  test("inset stops and a small Dot in a shared column; a junction alone on one slot keeps its ring (Q23, Q31, Q38)", () => {
    const log = paint();
    expect(arcs(log, 2).length).toBeGreaterThanOrEqual(2); // stops' Paper dots
    expect(arcs(log, 3.75)).toHaveLength(1); // the small Dot ring
    expect(log).toMatchSnapshot();
  });

  test("a capsule over Focus marks it; Walk crossing under Admin gets a mark and Admin its Paper edges (Q24, Q43, Q48, Q49)", () => {
    const log = paint();
    expect(log.filter((l) => l === "strokeStyle=text").length).toBeGreaterThan(0); // the capsule's Ink outline
    expect(log.filter((l) => l === "lineWidth=14")).toHaveLength(1); // Admin's edges at the one crossing
    expect(log.filter((l) => l === "lineWidth=2").length).toBeGreaterThan(1); // marks
  });

  test("a Line still moving wears no marks and makes no crossing edges until it rests (T65 Q92)", () => {
    const moving = paint({ moving: (id) => id === 7 || id === 8 }); // Walk, and Focus under the capsule
    expect(moving.filter((l) => l === "lineWidth=14")).toHaveLength(0);
    expect(moving.filter((l) => l === "lineWidth=2").length).toBeLessThan(paint().filter((l) => l === "lineWidth=2").length);
  });

  test("the selected station's Red ring hugs a stop, and follows a capsule (Q32)", () => {
    expect(arcs(paint({ selectedId: 2, selectedStation: "start" }), 6)).toHaveLength(1);
    const capsule = paint({ selectedId: 5, selectedStation: "end" });
    expect(capsule.filter((l) => l.startsWith("arc(") && l.split(",")[2] === String(8 + 2.75))).toHaveLength(4); // a box's four corners (Q67 f)
  });

  test("labels in one column stack, a dot in the Line's colour before a moved one; open, the duration (Q50, Q51, Q58)", () => {
    const shut = paint();
    expect(texts(shut)).toContain("Lunch");
    const open = paint({ hoveredId: 1, labelOpen: (_id, isOpen) => (isOpen ? 1 : 0) });
    expect(texts(open)).toContain("4 Hr.");
    expect(open.filter((l) => l.startsWith("strokeText(")).length).toBeGreaterThan(0);
  });

  test("an open label lies over a neighbour's station, readable; closed, it is cut before it (T69 Q62 rolled back)", () => {
    const two = [at(1, 480, 720, [0, 0], [0, 0], "A long topic that runs far to the right"), at(2, 480, 600, [1, 1], [0, 0], "Next")];
    const twoLanes = new Map(two.map((e) => [e.id, e.startCol ?? 0]));
    const run = (patch: Partial<BodyContext<null>>) => {
      const { ctx, log } = recordingCtx();
      paintBandBodies(frameOf(ctx, { cssW: 600 }), bandOf(two), bodyContext(twoLanes, [], patch));
      return log;
    };
    const open = run({ hoveredId: 1, labelOpen: (_id, isOpen) => (isOpen ? 1 : 0) });
    const topic = open.indexOf("fillText(A long topic that runs far to the right,126,494)");
    expect(topic).toBeGreaterThan(-1);
    expect(open.slice(topic).some((l) => l.startsWith("arc("))).toBe(false); // nothing drawn over it
    expect(texts(run({}))).toEqual([expect.stringMatching(/^A.*…$/), "Next", "t480 – t600"]);
    expect(texts(open)).toEqual(["Next", "t480 – t600", two[0].topic, "t480 – t720", "4 Hr."]);
  });

  test("a ring another Line's bend runs over gets a mark on that Line, and is drawn again on top, its Red ring too (Q28, Q32, Q48)", () => {
    const pair = [at(1, 600, 700, [1, 1], [0, 0], "Alone"), at(2, 480, 720, [0, 2], [0, 0], "Bend")];
    const afterMark = (patch: Partial<BodyContext<null>>) => {
      const { ctx, log } = recordingCtx();
      paintBandBodies(frameOf(ctx, { cssW: 600 }), bandOf(pair), bodyContext(new Map(pair.map((e) => [e.id, e.startCol ?? 0])), [], patch));
      const mark = log.indexOf("lineWidth=2"); // the mark on Bend, at Alone's start
      expect(mark).toBeGreaterThan(-1);
      return log.slice(mark).filter((l) => l.startsWith("arc(174,600,"));
    };
    expect(afterMark({})).toHaveLength(1); // Alone's ring, again on top
    const selected = afterMark({ selectedId: 1, selectedStation: "start" });
    expect(selected.slice(-2)).toEqual(["arc(174,600,8,0,6.28)", "arc(174,600,11.5,0,6.28)"]); // and its Red ring last
  });
});

const manip = (patch: Partial<ManipState>): ManipState => ({
  id: 1,
  mode: "move",
  stationTime: "free",
  originStartAbs: 600,
  originEndAbs: 660,
  pointerOriginAbs: 620,
  previewStartAbs: 600,
  previewEndAbs: 660,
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

  test("draw ghost: the Line along its landed path (V3.4 T73 Q4); a Dot shows one time, a Line its range, snapped to the zoom's unit (T60)", () => {
    const draw = (startAbs: number, endAbs: number, step: number) => {
      const { ctx, log } = recordingCtx();
      paintDrawGhost(frameOf(ctx), { pts: [{ x: 110, y: 100 }, { x: 110, y: 140 }, { x: 174, y: 160 }, { x: 174, y: 200 }], startAbs, endAbs }, stamp, step);
      return log;
    };
    const label = (startAbs: number, endAbs: number, step: number) => texts(draw(startAbs, endAbs, step)).slice(-1);
    expect(label(602, 602, 5)).toEqual(["t600"]);
    expect(label(601, 662, 5)).toEqual(["t600 – t660"]);
    expect(label(602.4, 602.4, 1)).toEqual(["t602"]);
    expect(label(601, 662, 1)).toEqual(["t601 – t662"]);
    const line = draw(600, 660, 5);
    expect(line).toEqual(expect.arrayContaining(["moveTo(110,100)", "lineTo(174,200)", "translate(110,100)", "translate(174,200)"])); // the path, both rings
    const faint = line.indexOf("globalAlpha=0.55"); // a ghost's strength, as a placed block's (T73 C6)
    expect(faint).toBeGreaterThan(-1);
    expect(faint).toBeLessThan(line.indexOf("moveTo(110,100)"));
    const beforePill = line.slice(0, line.findIndex((l) => l.startsWith("fillText(t600 – t660")));
    const count = (op: string) => beforePill.filter((l) => l === op).length;
    expect(count("restore()")).toBe(count("save()")); // the time pill at full strength
  });

  test("draw ghost (V3.4 T78 Q2): its Line at 55%, each ring's Paper fill solid over it, the ring's outline at 55%", () => {
    /** Each fill() and stroke() of the ghost (up to its outermost restore), with the strength in effect. */
    const strengths = (log: string[]) => {
      const out: string[] = [];
      const stack: number[] = [];
      let alpha = 1;
      for (const op of log) {
        if (op === "save()") stack.push(alpha);
        else if (op === "restore()") {
          alpha = stack.pop() ?? 1;
          if (stack.length === 0) break; // the ghost is painted; the time pill follows
        }
        else if (op.startsWith("globalAlpha=")) alpha = Number(op.slice("globalAlpha=".length));
        else if (op === "fill()" || op === "stroke()") out.push(`${op}@${alpha}`);
      }
      return out;
    };
    const { ctx, log } = recordingCtx();
    paintDrawGhost(frameOf(ctx), { pts: [{ x: 110, y: 100 }, { x: 110, y: 140 }, { x: 174, y: 160 }, { x: 174, y: 200 }], startAbs: 600, endAbs: 660 }, stamp, 5);
    // The Line, then the start ring, then the end ring: each ring filled solid, then outlined.
    expect(strengths(log)).toEqual(["stroke()@0.55", "fill()@1", "stroke()@0.55", "fill()@1", "stroke()@0.55"]);
    const dot = recordingCtx();
    paintDrawGhost(frameOf(dot.ctx), { pts: [{ x: 110, y: 100 }], startAbs: 600, endAbs: 600 }, stamp, 5);
    expect(strengths(dot.log)).toEqual(["fill()@1", "stroke()@0.55"]);
  });

  test("precision cue text per phase; the axis border", () => {
    const { ctx, log } = recordingCtx();
    paintPrecisionCue(frameOf(ctx), "start_committed");
    paintAxisBorder(frameOf(ctx));
    expect(texts(log)).toEqual(["Precision · click-hold to place end · Esc cancel"]);
    expect(log).toContain("moveTo(68.5,0)");
  });
});

// V3.4 T70 Q14: a row entering is left out of the band and drawn by its presence look; every row's look is kept.
describe("paintBandBodies: rows entering (V3.4 T70)", () => {
  const entries = [entry(1, 480, 540), entry(2, 540, 600), entry(3, 700, 700)];
  const lanes = new Map([
    [1, 0],
    [2, 0],
    [3, 1],
  ]);

  test("an entering row gets no band paint (no hook, no junction with it); every row's look is kept", () => {
    const { ctx, log } = recordingCtx();
    const calls: string[] = [];
    const looks: number[] = [];
    const bc = bodyContext(lanes, calls, { presence: (id) => (id === 2 ? 0.5 : null), onLook: (l) => looks.push(l.id) });
    paintBandBodies(frameOf(ctx), bandOf(entries), bc);
    expect(calls).toEqual(["after:1@110", "after:3@174"]); // 2 is not a band row, so no junction at 540
    expect(looks.sort()).toEqual([1, 2, 3]);
    expect(texts(log)).toContain("T2"); // its label, fading in with it
  });

  test("an entering row at 0 draws nothing; its look still keeps its path and colour", () => {
    const { ctx, log } = recordingCtx();
    const kept: { id: number; pts: { x: number; y: number }[]; colour: string; isDot: boolean }[] = [];
    paintBandBodies(frameOf(ctx), bandOf([entry(1, 480, 540)]), bodyContext(new Map([[1, 0]]), [], { presence: () => 0, onLook: (l) => kept.push(l) }));
    expect(log.filter((l) => l.startsWith("stroke") || l.startsWith("fillText("))).toEqual([]);
    expect(kept).toMatchObject([{ id: 1, colour: "#4670F6", isDot: false, pts: [{ y: 480 }, { y: 540 }] }]);
  });

  test("with no row in transit the band paints as before", () => {
    const a = recordingCtx();
    const b = recordingCtx();
    paintBandBodies(frameOf(a.ctx), bandOf(entries), bodyContext(lanes, []));
    paintBandBodies(frameOf(b.ctx), bandOf(entries), bodyContext(lanes, [], { presence: () => null, onLook: () => {} }));
    expect(b.log).toEqual(a.log);
  });
});

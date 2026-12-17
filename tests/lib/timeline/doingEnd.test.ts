// The Doing end on the canvas (V3.2 T51): the notched arrowhead's geometry, its glow, how it is
// painted and selected, the trucks ending at its tails, and the now line breaking around it.
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { arrowNotchInset, arrowVerts, traceHead } from "../../../src/lib/timeline/doingPaint/geometry";
import { JOINT_LAYERS, jointFade } from "../../../src/lib/timeline/doingPaint/joint";
import { paintDoingChrome } from "../../../src/lib/timeline/doingPaint/chrome";
import { paintDoingCharge } from "../../../src/lib/timeline/doingPaint/charge";
import { nowLineGap, nowLineSegments, paintNowLine } from "../../../src/lib/timeline/nowCluster";
import { nearestOnPath } from "../../../src/lib/timeline/linePath";
import type { PathPoint } from "../../../src/lib/timeline/doingPaint/types";
import { recordingCtx, stubTokens } from "../../support/canvas";

const metrics = { dotR: 8, headR: 10, roundFrac: 0.28, lineW: 10, ringW: 3.5 };

/** Distance from `p` to the line through `a` and `b`. */
function toLine(p: PathPoint, a: PathPoint, b: PathPoint): number {
  return Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
}

describe("arrowhead geometry", () => {
  test("twice the list mark: 20 × 20 centred on the end, tip down, the notch 4.04 deep", () => {
    expect(arrowVerts(100, 200, 10)).toEqual([
      { x: 100, y: 210 },
      { x: 110, y: 190 },
      { x: 100, y: 194.04 },
      { x: 90, y: 190 },
    ]);
    expect(arrowNotchInset(10)).toBeCloseTo(5.96);
  });

  test("growing keeps it symmetric and moves every edge by the same distance", () => {
    const [tip, right, notch, left] = arrowVerts(100, 200, 10);
    const g = arrowVerts(100, 200, 10, 3.5);
    expect(g[0].x).toBeCloseTo(100);
    expect(g[2].x).toBeCloseTo(100);
    expect(g[1].x - 100).toBeCloseTo(100 - g[3].x);
    expect(g[1].y).toBeCloseTo(g[3].y);
    for (const [p, a, b] of [[g[1], tip, right], [g[1], right, notch], [g[2], notch, left], [g[3], left, tip]] as const) {
      expect(toLine(p, a, b)).toBeCloseTo(3.5);
    }
  });
});

describe("the head as painted", () => {
  beforeAll(() => stubTokens());
  afterAll(() => vi.unstubAllGlobals());

  const paint = (selected: boolean, deferSelection?: (p: (c: CanvasRenderingContext2D) => void) => void, paintStart = false) => {
    const { ctx, log } = recordingCtx();
    paintDoingChrome({
      deferSelection,
      ctx,
      colour: "#a66ff0",
      cx: 100,
      y0: 50,
      y1: 200,
      paintStart,
      paintEnd: true,
      selected,
      selectedAccent: "#da291c",
      shadowColour: "rgba(26,26,24,0.35)",
      alphaMul: 1,
      metrics,
    });
    return log;
  };

  test("the solid head in the activity colour: no hole, no outline stroke, no rim", () => {
    const log = paint(false);
    const head = log.slice(log.lastIndexOf("beginPath()"));
    expect(head.filter((c) => c.startsWith("quadraticCurveTo("))).toHaveLength(3);
    expect(head).toContain("fillStyle=#a66ff0");
    expect(head).toContain("fill()");
    expect(head).not.toContain("stroke()");
    expect(log.filter((c) => c === "fill()")).toHaveLength(1);
  });

  test("the head casts an Ink shadow 3px down, blurred 5.25px (U10, U13)", () => {
    const log = paint(false);
    const head = log.slice(log.lastIndexOf("save()"), log.lastIndexOf("restore()"));
    expect(head).toContain("shadowColor=rgba(26,26,24,0.35)");
    expect(head).toContain("shadowOffsetY=3"); // canvas scale 1
    expect(head).toContain("shadowBlur=5.25");
    expect(head).toContain("fillStyle=#a66ff0");
    expect(head).toContain("fill()");
  });

  test("without the head: the rail alone, no shadow", () => {
    const { ctx, log } = recordingCtx();
    paintDoingChrome({ ctx, colour: "#a66ff0", cx: 100, y0: 50, y1: 200, paintStart: false, paintEnd: false, selected: false, selectedAccent: "#da291c", shadowColour: "rgba(26,26,24,0.35)", alphaMul: 1, metrics });
    expect(log).toContain("stroke()");
    expect(log.some((c) => c.startsWith("shadow"))).toBe(false);
    expect(log).not.toContain("fill()");
  });

  test("selected: a 2px outline that follows the head 1.75px out (a Dot's 0.75px gap), not a circle (F3, U10)", () => {
    const log = paint(true);
    const outline = log.slice(log.lastIndexOf("beginPath()"));
    expect(outline.filter((c) => c.startsWith("quadraticCurveTo("))).toHaveLength(3);
    expect(outline[outline.length - 1]).toBe("stroke()");
    expect(log).toContain("lineWidth=2");
    // The outline's tip: the head's tip (200 + 10) pushed 1.75px out along the tip's bisector.
    const tip = arrowVerts(100, 200, 10, 1.75)[0];
    const tipCurve = outline.find((c) => c.startsWith("quadraticCurveTo(100,"));
    expect(Number(tipCurve?.split(",")[1])).toBeCloseTo(tip.y, 1);
    expect(tip.y).toBeGreaterThan(211.75); // more than 1.75px below the head's tip: out along the bisector
  });

  test("selected with the start ring too: a circle 3.5 out from the ring, then the head's outline (F3)", () => {
    const log = paint(true, undefined, true);
    const marks = log.slice(log.lastIndexOf("strokeStyle=#da291c"));
    expect(marks).toContain("arc(100,50,11.5,0,6.28)"); // dotR 8 + 3.5
    expect(marks.filter((c) => c === "stroke()")).toHaveLength(2);
  });

  test("with deferSelection the outline is handed back, not drawn; drawn when the caller asks (F2)", () => {
    const later: ((c: CanvasRenderingContext2D) => void)[] = [];
    const log = paint(true, (p) => later.push(p));
    expect(log).not.toContain("strokeStyle=#da291c");
    expect(later).toHaveLength(1);
    const after = recordingCtx();
    later[0](after.ctx);
    expect(after.log).toContain("strokeStyle=#da291c");
    expect(after.log[after.log.length - 1]).toBe("stroke()");
  });
});

describe("the joint: the rail fades out into the head in a V (U14, U16)", () => {
  const rail = (y0: number) => {
    const { ctx, log } = recordingCtx();
    paintDoingChrome({ ctx, colour: "#a66ff0", cx: 100, y0, y1: 200, paintStart: false, paintEnd: true, selected: false, selectedAccent: "#da291c", shadowColour: "rgba(26,26,24,0.35)", alphaMul: 1, metrics });
    return log.slice(0, log.lastIndexOf("save()")); // up to the head
  };

  test("an S-curve over 5px: 0 at the notch, half at 2.5px, full from 5px out", () => {
    expect(jointFade(0)).toBe(0);
    expect(jointFade(2.5)).toBeCloseTo(0.5);
    expect(jointFade(1)).toBeCloseTo(0.104); // slow off the notch: no hard edge
    expect(jointFade(5)).toBe(1);
    expect(jointFade(9)).toBe(1);
  });

  test("9 nested layers 0.625px apart; between two edges their opacities add up to the S-curve, opaque past 5px", () => {
    expect(JOINT_LAYERS.map((l) => l.grow)).toEqual([0, 0.625, 1.25, 1.875, 2.5, 3.125, 3.75, 4.375, 5]);
    let keep = 1;
    JOINT_LAYERS.forEach((l, j) => {
      keep *= 1 - l.alpha;
      const target = j === 8 ? 1 : jointFade((j + 0.5) * 0.625);
      expect(1 - keep).toBeCloseTo(target, 6);
    });
    expect(JOINT_LAYERS[8].alpha).toBe(1);
  });

  test("the rail is filled once per layer, each clipped to the rail minus the head grown that much: V edges", () => {
    const log = rail(50);
    expect(log.filter((c) => c === "fillRect(95,50,10,150)")).toHaveLength(9);
    expect(log.filter((c) => c === "clip(evenodd)")).toHaveLength(9);
    expect(log.filter((c) => c === "rect(95,50,10,150)")).toHaveLength(9);
    expect(log.filter((c) => c.startsWith("quadraticCurveTo("))).toHaveLength(9 * 3); // the grown arrowheads
    expect(log.some((c) => c.startsWith("createLinearGradient("))).toBe(false); // no flat gradient
    const alphas = log.filter((c) => c.startsWith("globalAlpha=")).map((c) => Number(c.slice(12)));
    expect(alphas).toContain(1); // the outermost layer
    expect(Math.min(...alphas)).toBeLessThan(0.05); // the layer at the notch: nearly see-through
  });

  test("a rail shorter than the fade is all fade", () => {
    expect(rail(192).filter((c) => c === "fillRect(95,192,10,8)")).toHaveLength(9);
  });

  test("the pulse dips through the joint with the rail; without the head it doesn't", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const alphas = (aoId: number, wrapEnd: boolean) => {
      const seen: number[] = [];
      for (let t = 0; t <= 20_000; t += 50) {
        const { ctx, log } = recordingCtx();
        paintDoingCharge({ ctx, aoId, colour: "#a66ff0", cx: 110, y0: 100, y1: 400, wrapStart: true, wrapEnd, nowMs: t, metrics, sending: true });
        for (const c of log) if (c.startsWith("globalAlpha=")) seen.push(Number(c.slice(12)));
      }
      return seen;
    };
    const dipped = alphas(41, true);
    expect(dipped.some((a) => a > 0 && a < 1)).toBe(true);
    expect(Math.min(...dipped)).toBeLessThan(0.2);
    expect(alphas(42, false)).toEqual([]);
    vi.restoreAllMocks();
  });
});

describe("the trucks end at the head's tails", () => {
  beforeAll(() => vi.spyOn(Math, "random").mockReturnValue(0.5));
  afterAll(() => vi.restoreAllMocks());

  /**
   * Where the trucks' ribbons end over 20s of a Doing from y 100 to y 400: the lowest point of each
   * plain `clip()` path made of straight lines (the trucks' ribbons; the rail clips with a rect, the
   * head with curves).
   */
  const ribbonEnd = (aoId: number, wrapEnd: boolean) => {
    let lowest = -Infinity;
    for (let t = 0; t <= 20_000; t += 250) {
      const { ctx, log } = recordingCtx();
      paintDoingCharge({ ctx, aoId, colour: "#a66ff0", cx: 110, y0: 100, y1: 400, wrapStart: true, wrapEnd, nowMs: t, metrics, sending: true });
      log.forEach((c, i) => {
        if (c !== "clip()") return;
        const path = log.slice(log.lastIndexOf("beginPath()", i), i);
        if (path.some((x) => x.startsWith("rect(") || x.startsWith("quadraticCurveTo("))) return;
        for (const x of path.filter((x) => x.startsWith("moveTo(") || x.startsWith("lineTo("))) {
          lowest = Math.max(lowest, Number(x.slice(7, -1).split(",")[1]));
        }
      });
    }
    return lowest;
  };

  test("with the head drawn the trucks' ribbons end at the tails (y1 − 10); without it, at y1", () => {
    expect(ribbonEnd(31, true)).toBeCloseTo(390);
    expect(ribbonEnd(32, false)).toBeCloseTo(400);
  });

  test("a Doing shorter than the head has no trucks", () => {
    let trucks = 0;
    for (let t = 0; t <= 20_000; t += 250) {
      const { ctx, log } = recordingCtx();
      paintDoingCharge({ ctx, aoId: 33, colour: "#a66ff0", cx: 110, y0: 100, y1: 108, wrapStart: true, wrapEnd: true, nowMs: t, metrics, sending: true });
      trucks += log.filter((c) => c.startsWith("fillRect(")).length;
    }
    expect(trucks).toBe(0);
  });
});

describe("nowLineSegments", () => {
  test("no head: one piece across", () => {
    expect(nowLineSegments(68, 500, [])).toEqual([[68, 500]]);
  });

  test("a head breaks the line at its gap", () => {
    expect(nowLineSegments(68, 500, [[191, 209]])).toEqual([
      [68, 191],
      [209, 500],
    ]);
  });

  test("overlapping heads make one gap; heads come in any order", () => {
    expect(nowLineSegments(68, 500, [[291, 309], [191, 209], [201, 219]])).toEqual([
      [68, 191],
      [219, 291],
      [309, 500],
    ]);
  });

  test("a head at either edge leaves no sliver", () => {
    expect(nowLineSegments(68, 500, [[61, 79]])).toEqual([[79, 500]]);
    expect(nowLineSegments(68, 500, [[486, 504]])).toEqual([[68, 486]]);
  });
});

describe("the now line's gap at a Doing head (V3.4 T79 Q5)", () => {
  const head = (deg: number) => ({ cx: 200, cy: 300, half: 13, turn: (deg * Math.PI) / 180 });
  /** The head's rounded outline as points, read from what the canvas traces. */
  const outline = (deg: number): PathPoint[] => {
    const pts: PathPoint[] = [];
    const ctx = {
      moveTo: (x: number, y: number) => pts.push({ x, y }),
      lineTo: (x: number, y: number) => pts.push({ x, y }),
      quadraticCurveTo: (qx: number, qy: number, x: number, y: number) => {
        const from = pts[pts.length - 1];
        for (let i = 1; i <= 20; i++) {
          const t = i / 20;
          const u = 1 - t;
          pts.push({ x: u * u * from.x + 2 * u * t * qx + t * t * x, y: u * u * from.y + 2 * u * t * qy + t * t * y });
        }
      },
      closePath: () => pts.push(pts[0]),
    } as unknown as CanvasRenderingContext2D;
    traceHead(ctx, head(deg));
    return pts;
  };

  test("a straight head: 10.5 each side, as before (V3.2 T51 Q10)", () => {
    const [left, right] = nowLineGap(head(0));
    expect(left).toBeCloseTo(189.5, 9);
    expect(right).toBeCloseTo(210.5, 9);
  });

  test("turned, it follows the head: wider on the tail's side, the mirror image to the other side", () => {
    const [left, right] = nowLineGap(head(45));
    expect(200 - left).toBeCloseTo(18.3, 1); // at 10.5 the Red line ran 5px over the tail
    expect(right - 200).toBeLessThan(10.5);
    const mirror = nowLineGap(head(-45));
    expect(mirror[0]).toBeCloseTo(400 - right);
    expect(mirror[1]).toBeCloseTo(400 - left);
  });

  test("at any angle the 2px line keeps the room it has at a straight head, 3px or so to the nearest part", () => {
    for (let deg = -90; deg <= 90; deg += 5) {
      const shape = outline(deg);
      for (const x of nowLineGap(head(deg))) {
        const room = Math.min(...[299, 300, 301].map((y) => nearestOnPath(shape, { x, y }).d));
        expect(room).toBeGreaterThan(2.6);
        expect(room).toBeLessThan(3.3);
      }
    }
  });

  test("painted: the Red line stops at the gap and goes on past it", () => {
    const { ctx, log } = recordingCtx();
    paintNowLine(ctx, { cssW: 500, nowY: 300, color: "red", heads: [head(0)] });
    expect(log.slice(0, log.indexOf("stroke()")).filter((c) => /^(moveTo|lineTo)\(/.test(c))).toEqual(["moveTo(68,300)", "lineTo(189.5,300)", "moveTo(210.5,300)", "lineTo(500,300)"]);
  });
});

// The Doing arrowhead's one shape (V3.4 T59 Q13): the canvas draws it, the list mark and the property
// editor's station write it as SVG. Pinned first: what the canvas draws (TEST-1, ONE-2).
import { describe, expect, test } from "vitest";
import { addArrowPath, arrowSvgPath, arrowVerts, arrowVertsPointing, headAt, headReach, headVerts } from "../../../src/lib/timeline/doingPaint/geometry";
import { linePath } from "../../../src/lib/timeline/linePath";

/** A stand-in canvas that records every path call, rounded to 1/1000. */
function recorder() {
  const calls: string[] = [];
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const ctx = {
    moveTo: (x: number, y: number) => calls.push(`M ${r(x)} ${r(y)}`),
    lineTo: (x: number, y: number) => calls.push(`L ${r(x)} ${r(y)}`),
    quadraticCurveTo: (cx: number, cy: number, x: number, y: number) => calls.push(`Q ${r(cx)} ${r(cy)} ${r(x)} ${r(y)}`),
    closePath: () => calls.push("Z"),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe("the canvas's arrowhead path (pinned)", () => {
  test("the Doing end at half 13, plain and grown", () => {
    for (const grow of [0, 1.75]) {
      const { ctx, calls } = recorder();
      addArrowPath(ctx, arrowVerts(100, 200, 13, grow), 13);
      expect(calls).toMatchSnapshot();
    }
  });
});

describe("the head turned along its Line (V3.4 T79)", () => {
  const turned = (turn: number, grow = 0) => headVerts({ cx: 100, cy: 200, half: 13, turn }, grow);

  test("not turned: the numbers it always had", () => {
    expect(turned(0)).toEqual(arrowVerts(100, 200, 13));
    expect(turned(0, 1.75)).toEqual(arrowVerts(100, 200, 13, 1.75));
  });

  test("45° to the right: the tip down and right of the centre, the notch behind it, the same size", () => {
    const [tip, right, notch, left] = turned(Math.PI / 4);
    const half = 13 * Math.SQRT1_2;
    expect(tip.x).toBeCloseTo(100 + half);
    expect(tip.y).toBeCloseTo(200 + half);
    expect(notch.x - 100).toBeCloseTo(notch.y - 200); // on the tip's axis
    expect(notch.x).toBeLessThan(100);
    expect(right.x).toBeCloseTo(100); // one tail straight up, the other straight left
    expect(left.y).toBeCloseTo(200);
    expect(Math.hypot(left.x - 100, left.y - 200)).toBeCloseTo(13 * Math.SQRT2);
  });

  test("a quarter turn is the list mark's, pointing right", () => {
    arrowVertsPointing(100, 200, 13, "right").forEach((p, i) => {
      expect(turned(Math.PI / 2)[i].x).toBeCloseTo(p.x);
      expect(turned(Math.PI / 2)[i].y).toBeCloseTo(p.y);
    });
  });

  test("headAt: straight down a straight Line's spine; on a turned Line, on its path and along it", () => {
    expect(headAt(undefined, 100, 200, 13)).toEqual({ cx: 100, cy: 200, half: 13, turn: 0 });
    const rail = linePath({ x: 100, y: 0 }, { x: 164, y: 300 }, 150).points;
    expect(headAt(rail, 100, 50, 13)).toEqual({ cx: 100, cy: 50, half: 13, turn: 0 }); // its straight leg
    const bend = headAt(rail, 100, 150, 13);
    expect(bend.cx).toBeCloseTo(132);
    expect(bend.cy).toBe(150);
    expect(bend.turn).toBeCloseTo(Math.PI / 4);
  });

  test("headReach: the head's left and right within a few px of its middle; a turned tail reaches further", () => {
    const straight = headReach({ cx: 100, cy: 200, half: 13, turn: 0 }, 2);
    expect(straight[0]).toBeCloseTo(92.5, 9); // its sides are 6.5 out at the middle, 7.5 two px up
    expect(straight[1]).toBeCloseTo(107.5, 9);
    const right = headReach({ cx: 100, cy: 200, half: 13, turn: Math.PI / 4 }, 2);
    expect(right[0]).toBeCloseTo(100 - 15.3, 1); // the rounded tail, lying along the now line
    expect(right[1]).toBeLessThan(107);
    const left = headReach({ cx: 100, cy: 200, half: 13, turn: -Math.PI / 4 }, 2);
    expect(left[0]).toBeCloseTo(200 - right[1]); // the mirror image
    expect(left[1]).toBeCloseTo(200 - right[0]);
  });
});

describe("one shape, written as SVG for the list mark and the station", () => {
  // The list mark's path as it was typed out in AoMark.vue before T59 (24 × 16, pointing right).
  const LIST_MARK_BEFORE =
    "M21.764 6.882L16.236 4.118Q14 3 14.936 5.318L16.02 8L14.936 10.682Q14 13 16.236 11.882L21.764 9.118Q24 8 21.764 6.882Z";
  const numbers = (d: string) => d.match(/-?\d+(?:\.\d+)?/g)!.map(Number);

  test("pointing right at half 5 on (19, 8), it is the list mark's old path, number for number", () => {
    const d = arrowSvgPath(arrowVertsPointing(19, 8, 5, "right"), 5);
    expect(numbers(d)).toEqual(numbers(LIST_MARK_BEFORE));
    expect(d.replace(/[^A-Z]/g, "")).toBe(LIST_MARK_BEFORE.replace(/[^A-Z]/g, ""));
  });

  test("pointing down it is the canvas's shape: tip below, the notch on the centre line above", () => {
    const [tip, , notch] = arrowVertsPointing(12, 12, 12, "down");
    expect(tip).toEqual({ x: 12, y: 24 });
    expect(notch.x).toBe(12);
    expect(notch.y).toBeLessThan(12);
  });
});

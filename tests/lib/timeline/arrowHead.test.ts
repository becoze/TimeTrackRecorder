// The Doing arrowhead's one shape (V3.4 T59 Q13): the canvas draws it, the list mark and the property
// editor's station write it as SVG. Pinned first: what the canvas draws (TEST-1, ONE-2).
import { describe, expect, test } from "vitest";
import { addArrowPath, arrowSvgPath, arrowVerts, arrowVertsPointing } from "../../../src/lib/timeline/doingPaint/geometry";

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

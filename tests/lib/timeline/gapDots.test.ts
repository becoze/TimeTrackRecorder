// The gap ghosts' dots (V3.4 T80 Q16): 4 px wide, 8 px long, 5 px apart, corner 1 px, Grey at 45%,
// full on hover; a second or third one 40 px at each end, then clear over 16 px.
import { describe, expect, test } from "vitest";
import { recordingCtx } from "../../support/canvas";
import { paintGapDots, type GapDots } from "../../../src/lib/timeline/canvasKit/gapDots";

const GREY = "#5f5f5a";
/** A straight ghost from y 0 down, `len` px long. */
const ghost = (len: number, patch: Partial<GapDots> = {}): GapDots => ({
  pts: [{ x: 50, y: 0 }, { x: 50, y: len }],
  first: true,
  phase: 0,
  sharesStart: false,
  sharesEnd: false,
  hover: 0,
  strength: 1,
  ...patch,
});

interface Dot {
  y: number;
  length: number;
  alpha: number;
}
/** The dots painted: where each begins, its length and its strength. */
function dotsOf(ghosts: GapDots[], cssH = 2000): Dot[] {
  const { ctx, log } = recordingCtx();
  paintGapDots(ctx, ghosts, cssH, GREY);
  const out: Dot[] = [];
  let y = 0;
  let alpha = 1;
  for (const l of log) {
    if (l.startsWith("globalAlpha=")) alpha = Number(l.slice(12));
    const move = /^translate\(([\d.-]+),([\d.-]+)\)/.exec(l);
    if (move) y = Number(move[2]);
    const dot = /^roundRect\(0,-2,([\d.]+),4,([\d.]+)\)/.exec(l);
    if (dot) {
      out.push({ y, length: Number(dot[1]), alpha });
      expect(Number(dot[2])).toBeLessThanOrEqual(1);
    }
  }
  return out;
}

describe("paintGapDots", () => {
  test("the first one at rest: whole, 8 px dots every 13 px at 45%", () => {
    expect(dotsOf([ghost(100)])).toEqual([0, 13, 26, 39, 52, 65, 78, 91].map((y) => ({ y, length: 8, alpha: 0.45 })));
  });

  test("in Grey, its corners 1 px", () => {
    const { ctx, log } = recordingCtx();
    paintGapDots(ctx, [ghost(100)], 2000, GREY);
    expect(log).toContain(`fillStyle=${GREY}`);
    expect(log).toContain("roundRect(0,-2,8,4,1)");
  });

  test("a second one: 40 px whole at each end, then fainter over 16, its middle clear", () => {
    const dots = dotsOf([ghost(300, { first: false })]);
    expect(dots.filter((d) => d.y > 56 && d.y < 244 - 8)).toEqual([]);
    const start = dots.filter((d) => d.y < 100);
    expect(start.map((d) => d.alpha)).toEqual([0.45, 0.45, 0.45, 0.37, 0.06]);
    expect(start[4]).toMatchObject({ y: 52, length: 4 });
    expect(dots.filter((d) => d.y > 200).map((d) => d.alpha).slice(-2)).toEqual([0.45, 0.45]);
  });

  test("an end on an earlier ghost is not drawn twice", () => {
    expect(dotsOf([ghost(300, { first: false, sharesStart: true })]).every((d) => d.y > 200)).toBe(true);
    expect(dotsOf([ghost(300, { first: false, sharesEnd: true })]).every((d) => d.y < 100)).toBe(true);
    expect(dotsOf([ghost(300, { first: false, sharesStart: true, sharesEnd: true })])).toEqual([]);
  });

  test("hovered: full Grey grown along it from its start, its middle too", () => {
    const half = dotsOf([ghost(300, { first: false, hover: 0.5 })]).filter((d) => d.alpha === 1);
    expect([half[0].y, half[half.length - 1].y]).toEqual([0, 143]);
    expect(half.every((d) => d.y + d.length <= 150)).toBe(true);
    expect(dotsOf([ghost(300, { first: false, hover: 1 })]).filter((d) => d.alpha === 1)).toHaveLength(24); // 300 / 13, rounded up
  });

  test("its strength scales both, and at none nothing is painted", () => {
    expect(dotsOf([ghost(100, { strength: 0.5, hover: 1 })]).map((d) => d.alpha).filter((a, i, all) => all.indexOf(a) === i)).toEqual([0.23, 0.5]);
    expect(dotsOf([ghost(100, { strength: 0 })])).toEqual([]);
  });

  test("two that end together keep their dots in step there", () => {
    const ends = (dots: Dot[], len: number) => dots.filter((d) => len - d.y < 40).map((d) => Math.round((len - d.y) * 10) / 10);
    const first = dotsOf([ghost(100)]);
    const second = dotsOf([ghost(300, { first: false, hover: 1, phase: 100 - 300 })]).filter((d) => d.alpha === 1);
    expect(ends(second, 300)).toEqual(ends(first, 100));
  });

  test("only the dots in view are painted, at the same places", () => {
    const pts = [{ x: 50, y: -4000 }, { x: 50, y: 6000 }];
    const dots = dotsOf([ghost(0, { pts })], 1000);
    expect(dots.length).toBeLessThan(82);
    expect(dots[0].y).toBeLessThanOrEqual(0);
    expect(dots[dots.length - 1].y + 13).toBeGreaterThanOrEqual(1000);
    expect((dots[0].y + 4000) % 13).toBe(0);
  });

  test("on a bend each dot lies along it", () => {
    const { ctx, log } = recordingCtx();
    paintGapDots(ctx, [ghost(0, { pts: [{ x: 0, y: 0 }, { x: 70, y: 70 }] })], 2000, GREY);
    expect(log.filter((l) => l.startsWith("rotate(")).every((l) => l === "rotate(0.79)")).toBe(true);
  });
});

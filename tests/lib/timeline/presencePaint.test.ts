// A row entering or leaving (V3.4 T70 Q14, look a · Draw out / draw back): the parts' timing, and
// what one frame draws.
import { beforeAll, describe, expect, test } from "vitest";
import { paintPresence, presenceParts, type PresenceLook } from "../../../src/lib/timeline/canvasKit/presencePaint";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());

const line: PresenceLook = {
  id: 1,
  pts: [
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ],
  colour: "#4670F6",
  isDot: false,
  label: null,
  top: 0,
};

describe("presenceParts", () => {
  test("the start ring first, the Line drawing out, the end ring last, the label from a third in", () => {
    expect(presenceParts(0)).toEqual({ line: 0, startRing: 0, endRing: 0, label: 0, dot: 0 });
    const mid = presenceParts(0.5);
    expect(mid.startRing).toBe(1);
    expect(mid.line).toBeCloseTo(0.4 / 0.78);
    expect(mid.endRing).toBe(0);
    expect(mid.label).toBeCloseTo(0.15 / 0.65);
    expect(presenceParts(1)).toEqual({ line: 1, startRing: 1, endRing: 1, label: 1, dot: 1 });
  });

  test("a spring's overshoot is held to whole", () => {
    expect(presenceParts(1.1)).toEqual(presenceParts(1));
    expect(presenceParts(-0.1)).toEqual(presenceParts(0));
  });
});

describe("paintPresence", () => {
  test("half way: the Line drawn part of the way from its start, shifted by the scroll since", () => {
    const { ctx, log } = recordingCtx();
    paintPresence(ctx, line, 0.5, 20);
    expect(log).toContain("translate(0,20)");
    expect(log).toContain("moveTo(100,0)");
    const to = Math.round(100 * (0.4 / 0.78) * 100) / 100;
    expect(log.some((l) => l === `lineTo(100,${to})`)).toBe(true);
  });

  test("gone draws nothing", () => {
    const { ctx, log } = recordingCtx();
    paintPresence(ctx, line, 0);
    expect(log.filter((l) => l.startsWith("stroke") || l.startsWith("arc"))).toEqual([]);
  });
});

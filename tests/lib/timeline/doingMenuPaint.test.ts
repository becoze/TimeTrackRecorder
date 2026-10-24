// Mini-menu button paint (V3.3 T48): play and pause share one spot and hit area, left of the end.
import { describe, expect, test } from "vitest";
import { paintMenuButton } from "../../../src/lib/timeline/doingPaint/chrome";

/** Records what a 2D context is asked to do (enough for roundedPolygon + fill). */
function recordingCtx() {
  const calls = { fills: 0, moveTo: [] as [number, number][], fillStyle: "" };
  const ctx = {
    beginPath() {},
    closePath() {},
    arcTo() {},
    moveTo(x: number, y: number) {
      calls.moveTo.push([x, y]);
    },
    fill() {
      calls.fills += 1;
    },
    set fillStyle(v: string) {
      calls.fillStyle = v;
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const metrics = { dotR: 6, diamondR: 7.8, roundFrac: 0.28, lineW: 3, ringW: 2 };

describe("paintMenuButton", () => {
  test("play: one triangle; pause: two bars; same hit, left of the end, in the activity colour", () => {
    const play = recordingCtx();
    const pause = recordingCtx();
    const playHit = paintMenuButton(play.ctx, "play", 100, 50, "#ff0000", metrics);
    const pauseHit = paintMenuButton(pause.ctx, "pause", 100, 50, "#ff0000", metrics);
    expect([play.calls.fills, pause.calls.fills]).toEqual([1, 2]);
    expect(playHit).toEqual({ x: 80, y: 50, r: 12 });
    expect(pauseHit).toEqual(playHit);
    expect([play.calls.fillStyle, pause.calls.fillStyle]).toEqual(["#ff0000", "#ff0000"]);
    // Every point sits left of the end and within the 14px-tall button box.
    for (const [x, y] of [...play.calls.moveTo, ...pause.calls.moveTo]) {
      expect(x).toBeLessThan(100);
      expect(Math.abs(y - 50)).toBeLessThanOrEqual(7);
    }
  });
});

// The column guide (V3.4 T69 Q13–Q20; the slot ticks of Q44 taken out at the T69 check).
import { beforeAll, describe, expect, test } from "vitest";
import { columnEdgeX, FIRST_COLUMN_NUMBER, GUIDE_SPOT_PX, numberY, paintColumnEdges, paintColumnNumbers, spotAlpha, type GuideSpec } from "../../../src/lib/timeline/canvasKit/columnGuide";
import { columnAtSpineX } from "../../../src/lib/timeline/canvasKit/laneSnap";
import { laneSpineX } from "../../../src/lib/timeline/canvasKit/laneGeometry";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());

/** Both parts of the guide, as the shell paints them: edges, then (over the activities) numbers. */
function paintGuide(ctx: CanvasRenderingContext2D, g: GuideSpec) {
  paintColumnEdges(ctx, g);
  paintColumnNumbers(ctx, g);
}

describe("the column guide", () => {
  test("an edge sits exactly where a drop switches column (Q16)", () => {
    for (const c of [0, 1, 4]) {
      expect(columnAtSpineX(columnEdgeX(c) - 0.01)).toBe(c);
      expect(columnAtSpineX(columnEdgeX(c) + 0.01)).toBe(c + 1);
    }
  });

  test("on the main lane (V3.4 T75 Q1): each number over its column's main lane, each edge halfway between two", () => {
    for (const c of [0, 1, 4]) expect(columnEdgeX(c)).toBe((laneSpineX(c) + laneSpineX(c + 1)) / 2);
    const { ctx, log } = recordingCtx();
    paintGuide(ctx, { x: laneSpineX(1), y: 300, land: { col: 1 }, alpha: 1, height: 800, colours: { line: "l", number: "n", aim: "a" } });
    const xs = log.filter((l) => l.startsWith("fillText(")).map((l) => Number(l.split(",")[1]));
    expect(xs).toEqual([laneSpineX(0), laneSpineX(1), laneSpineX(2)]);
  });

  test("the spotlight: whole within two thirds of its radius, nothing at its edge (Q15)", () => {
    expect([spotAlpha(0), spotAlpha(80), spotAlpha(100), spotAlpha(GUIDE_SPOT_PX), spotAlpha(500)]).toEqual([1, 1, 0.5, 0, 0]);
  });

  test("numbers from the first column's number, 28px above the pointer; the landing column in Ink; no slot ticks (Q17, Q18)", () => {
    const { ctx, log } = recordingCtx();
    const x = laneSpineX(1);
    paintGuide(ctx, { x, y: 300, land: { col: 1 }, alpha: 1, height: 800, colours: { line: "#line", number: "#grey", aim: "#ink" } });
    const numbers = log.filter((l) => l.startsWith("fillText("));
    expect(numbers.map((l) => l.split(",")[0].slice(9))).toEqual([`${FIRST_COLUMN_NUMBER}`, `${FIRST_COLUMN_NUMBER + 1}`, `${FIRST_COLUMN_NUMBER + 2}`]);
    expect(numbers.every((l) => l.endsWith(",272)"))).toBe(true);
    const inkAt = log.indexOf("fillStyle=#ink");
    expect(log[inkAt + 1]).toMatch(/^fillText\(1,/);
    expect(log.filter((l) => l.startsWith("fillRect("))).toEqual([]);
  });

  test("the numbers go above the dragged row's open label when they would meet it, else stay above the pointer", () => {
    const g = { x: 200, y: 300, land: { col: 0 }, alpha: 1, height: 800, colours: { line: "l", number: "n", aim: "a" } };
    expect(numberY({ ...g, labelTop: 100 })).toBe(272); // the label is far above
    const lifted = numberY({ ...g, labelTop: 260 }); // the label's rows run from 253 to 313
    expect(lifted + 16 * 1.47 / 2).toBeLessThanOrEqual(260 - 7 - 4);
  });

  test("held inside the canvas; nothing while faded out (Q19, Q20)", () => {
    const { ctx, log } = recordingCtx();
    paintGuide(ctx, { x: laneSpineX(0), y: -50, land: { col: 0 }, alpha: 1, height: 800, colours: { line: "l", number: "n", aim: "a" } });
    expect(log.find((l) => l.startsWith("fillText("))).toMatch(/,15\.76\)$/); // half the number's height and 4px in
    const quiet = recordingCtx();
    paintGuide(quiet.ctx, { x: 200, y: 300, land: { col: 0 }, alpha: 0, height: 800, colours: { line: "l", number: "n", aim: "a" } });
    expect(quiet.log).toEqual([]);
  });
});

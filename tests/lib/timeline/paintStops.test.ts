// Junction mode's second Red ring (V3.4 T65 Q36, Q87): round a ring or a stop, along a capsule.
import { beforeAll, describe, expect, test } from "vitest";
import { paintJunctionModeRing } from "../../../src/lib/timeline/canvasKit/paintStops";
import { RING_R, STOP_R } from "../../../src/lib/timeline/canvasKit/stationLooks";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());

describe("paintJunctionModeRing", () => {
  const shape = (look: string, x1 = 100) => ({ look, x0: 100, x1, y: 50, h: RING_R });

  test("a ring and a stop: one circle outside the selection ring", () => {
    for (const [look, r] of [["ring", 14.75], ["stop", STOP_R + 5]] as const) {
      const { ctx, log } = recordingCtx();
      paintJunctionModeRing(ctx, shape(look), "#red");
      expect(log.filter((l) => l.startsWith("arc("))).toEqual([`arc(100,50,${r},0,6.28)`]);
      expect(log).toContain("strokeStyle=#red");
    }
  });

  test("a capsule: its outline widened, four corners", () => {
    const { ctx, log } = recordingCtx();
    paintJunctionModeRing(ctx, shape("capsule", 119), "#red");
    expect(log.filter((l) => l.startsWith("arc(")).map((l) => l.split(",")[2])).toEqual(["14.75", "14.75", "14.75", "14.75"]);
  });
});

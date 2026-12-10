// One station rule (V3.4 T74 Q8, Q12, Q13, Q19): a station's traits by its row, and the limit no
// station crosses.
import { describe, expect, test } from "vitest";
import { holdLimit, stationTraits, type RowFacts } from "../../../src/lib/timeline/stationTraits";
import type { StationKey } from "../../../src/lib/timeline/stationMoves";

const free: RowFacts = { inPlan: false, running: false };
const plan: RowFacts = { inPlan: true, running: false };
const running: RowFacts = { inPlan: false, running: true };
const runningPlan: RowFacts = { inPlan: true, running: true };

describe("stationTraits", () => {
  test("each kind of row, each station (Q13)", () => {
    const stations: StationKey[] = ["start", "end", "dot"];
    const table = (row: RowFacts) => stations.map((s) => stationTraits(row, s));
    const F = { time: "free", join: true };
    const P = { time: "plan", join: false };
    const N = { time: "now", join: false };
    expect(table(free)).toEqual([F, F, F]);
    expect(table(plan)).toEqual([P, P, P]);
    expect(table(running)).toEqual([F, N, F]);
    expect(table(runningPlan)).toEqual([P, N, P]); // its end is now before it is the plan's
  });
});

describe("holdLimit: never cross a held station (Q13, Q19)", () => {
  test("a start stops `margin` before a now end, at now; a free end sets no limit", () => {
    expect(holdLimit(running, "start", 400, 420, 1)).toBe(419);
    expect(holdLimit(running, "start", 400, 420, 5)).toBe(415);
    expect(holdLimit(free, "start", 400, 420, 1)).toBeNull();
    expect(holdLimit(running, "start", 400, undefined, 1)).toBeNull(); // no clock: no now
  });

  test("a plan's station holds where it is; an end stops `margin` after a held start", () => {
    expect(holdLimit(plan, "start", 400, 420, 5)).toBe(395);
    expect(holdLimit(plan, "end", 300, 420, 5)).toBe(305);
    expect(holdLimit(running, "end", 300, 420, 5)).toBeNull(); // a running start is free
  });
});

// The canvas's one motion core (V3.4 T62 A13): coordinates on springs, re-aimed without seams.
import { describe, expect, test } from "vitest";
import { createAoMotion, type AoCoords } from "../../src/lib/motion/aoMotion";

const at = (x: number, startAbs: number, endAbs: number, bendMin = 0): AoCoords => ({ startX: x, endX: x, startAbs, endAbs, labelX: 0, bendMin });
/** Steps `ms` of time in 16 ms frames. */
const run = (core: ReturnType<typeof createAoMotion>, ms: number) => {
  for (let t = 0; t < ms; t += 16) core.step(0.016);
};

describe("aoMotion", () => {
  test("a first aim shows the target at once; `from` starts it elsewhere (a Line just drawn)", () => {
    const core = createAoMotion();
    expect(core.aim(1, at(110, 600, 660), "change")).toEqual(at(110, 600, 660));
    expect(core.isMoving(1)).toBe(false);
    const drawn = core.aim(2, at(110, 600, 660), "settle", { from: { startX: 150, endX: 150 } });
    expect(drawn.startX).toBe(150);
    expect(core.movingIds()).toEqual([2]);
    run(core, 600);
    expect(core.displayed(2)?.startX).toBeCloseTo(110, 0);
    expect(core.isMoving(2)).toBe(false);
  });

  test("change: a time edit grows slow–fast–slow and arrives in about half a second", () => {
    const core = createAoMotion();
    core.aim(1, at(110, 600, 660), "change");
    core.aim(1, at(110, 600, 720), "change");
    const ends: number[] = [];
    for (let i = 0; i < 40; i++) {
      core.step(0.016);
      ends.push(core.displayed(1)?.endAbs ?? 0);
    }
    const steps = ends.slice(1).map((e, i) => e - ends[i]);
    const fastest = steps.indexOf(Math.max(...steps));
    expect(fastest).toBeGreaterThan(1); // it speeds up first…
    expect(steps[steps.length - 1]).toBeLessThan(steps[fastest] / 4); // …and slows into the end
    expect(ends[31]).toBeGreaterThan(719); // ~0.5 s
    expect(Math.max(...ends)).toBeLessThan(720.6); // no visible overshoot
  });

  test("re-aiming mid-motion carries on smoothly (a burst of ▲ clicks): no restart, no jump back", () => {
    const core = createAoMotion();
    core.aim(1, at(110, 600, 660), "change");
    core.aim(1, at(110, 600, 661), "change");
    run(core, 64);
    const before = core.displayed(1)?.endAbs ?? 0;
    core.aim(1, at(110, 600, 662), "change");
    core.step(0.016);
    expect(core.displayed(1)?.endAbs).toBeGreaterThan(before);
  });

  test("a kind per coordinate (V3.4 T73 Q9, Q14): a create ghost's pointer station follows while its other station settles; one kind as before", () => {
    const two = createAoMotion();
    const one = createAoMotion();
    const target = { ...at(110, 600, 660), endX: 200 };
    two.aim(-1, target, "settle", { from: { startX: 150, endX: 150 }, kinds: { endX: "follow" } });
    one.aim(1, target, "settle", { from: { startX: 150, endX: 150 } });
    run(two, 80);
    run(one, 80);
    expect(two.displayed(-1)?.endX).toBeGreaterThan(188); // the pointer's station: follow, 80% there in 80 ms
    expect(one.displayed(1)?.endX).toBeLessThan((two.displayed(-1)?.endX ?? 0) - 5); // the same coordinate on settle lags further
    expect(two.displayed(-1)?.startX).toBeCloseTo(one.displayed(1)?.startX ?? 0, 6); // the rest: settle, as one kind
    const x = two.displayed(-1)?.endX ?? 0;
    two.aim(-1, target, "settle"); // a kind per coordinate dropped: back to one kind, keeping position
    expect(two.displayed(-1)?.endX).toBe(x);
  });

  test("rekey (V3.4 T73 Q16): a create ghost's motion becomes its saved row's, every position and speed kept; it replaces what the id held", () => {
    const core = createAoMotion();
    core.aim(-1, { ...at(110, 600, 660), endX: 200 }, "follow", { from: { endX: 150 } });
    run(core, 32);
    const ghost = core.displayed(-1);
    core.aim(7, at(300, 0, 0), "change"); // a frame that saw the row first
    core.rekey(-1, 7);
    expect(core.has(-1)).toBe(false);
    expect(core.displayed(7)).toEqual(ghost);
    core.aim(7, at(110, 600, 660), "settle"); // its landed column
    core.step(0.016);
    expect(Math.abs((core.displayed(7)?.endX ?? 0) - (ghost?.endX ?? 0))).toBeLessThan(5); // no jump
    run(core, 900);
    expect(core.displayed(7)?.endX).toBeCloseTo(110, 0);
  });

  test("rekey with the ends swapped: a ghost drawn upward keeps its press first, the row its start first", () => {
    const core = createAoMotion();
    core.aim(-1, { startX: 100, endX: 200, startAbs: 660, endAbs: 600, labelX: 0, bendMin: 30 }, "follow");
    core.rekey(-1, 8, true);
    expect(core.displayed(8)).toEqual({ startX: 200, endX: 100, startAbs: 600, endAbs: 660, labelX: 0, bendMin: 30 });
  });

  test("follow trails the pointer closely (80% there in 80 ms); changing kind keeps position and speed", () => {
    const core = createAoMotion();
    core.aim(1, at(110, 600, 660), "follow");
    core.aim(1, at(130, 600, 660), "follow"); // the recenter onto the pointer
    run(core, 80);
    const x = core.displayed(1)?.startX ?? 0;
    expect(x).toBeGreaterThan(126);
    expect(x).toBeLessThan(130);
    core.aim(1, at(110, 600, 660), "settle"); // dropped: back to its column
    core.step(0.016);
    expect(core.displayed(1)?.startX).toBeLessThan(x + 1); // no jump either way
    expect(core.displayed(1)?.startX).toBeGreaterThan(x - 5);
  });

  test("a stall moves at most 1/30 s worth, so a motion resumes instead of skipping (B7a)", () => {
    const core = createAoMotion();
    core.aim(1, at(110, 600, 660), "settle");
    core.aim(1, at(174, 600, 660), "settle");
    core.step(0.2); // a 200 ms stall
    const afterStall = core.displayed(1)?.startX ?? 0;
    const fresh = createAoMotion();
    fresh.aim(1, at(110, 600, 660), "settle");
    fresh.aim(1, at(174, 600, 660), "settle");
    fresh.step(1 / 30);
    expect(afterStall).toBeCloseTo(fresh.displayed(1)?.startX ?? 0, 6);
    expect(afterStall).toBeLessThan(140);
  });

  test("exact coordinates (a Doing's end at now) and reduced motion never lag", () => {
    const core = createAoMotion();
    core.aim(1, at(110, 600, 660), "change");
    expect(core.aim(1, at(110, 600, 700), "change", { exact: ["endAbs"] }).endAbs).toBe(700);
    expect(core.aim(1, at(174, 650, 700), "change", { instant: true })).toEqual(at(174, 650, 700));
  });

  test("the bend's time glides on the time spring (a Straighten, V3.4 T66 Q8); under reduced motion it jumps", () => {
    const core = createAoMotion();
    core.aim(1, at(110, 600, 720, 30), "change");
    core.aim(1, at(110, 600, 720, 60), "change");
    run(core, 96);
    const mid = core.displayed(1)?.bendMin ?? 0;
    expect(mid).toBeGreaterThan(30);
    expect(mid).toBeLessThan(60);
    expect(core.isTravelling(1)).toBe(true);
    run(core, 900);
    expect(core.displayed(1)?.bendMin).toBeCloseTo(60, 1);
    expect(core.aim(1, at(110, 600, 720, 10), "change", { instant: true }).bendMin).toBe(10);
  });

  test("an activity not aimed since the last prune is forgotten", () => {
    const core = createAoMotion();
    core.aim(1, at(110, 600, 660), "change");
    core.aim(2, at(174, 600, 660), "change");
    core.prune();
    core.aim(1, at(110, 600, 660), "change");
    core.prune();
    expect(core.has(1)).toBe(true);
    expect(core.has(2)).toBe(false);
  });
});

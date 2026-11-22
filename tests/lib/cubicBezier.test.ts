// The shared timing curve (V3.4 T62). The rail's load-in moved onto it from its own solver, which
// ran a coarse bisection (8 steps from scratch); the difference is measured here (ONE-2).
import { describe, expect, test } from "vitest";
import { cubicBezier } from "../../src/lib/motion/cubicBezier";

/** The rail's solver before T62 (`railLoadIn.ts`), copied as it was. */
function oldRailEase(x: number): number {
  const s = (t: number, p1: number, p2: number) => {
    const u = 1 - t;
    return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
  };
  const d = (t: number, p1: number, p2: number) => {
    const u = 1 - t;
    return 3 * u * u * p1 + 6 * u * t * (p2 - p1) + 3 * t * t * (1 - p2);
  };
  const tTarget = Math.min(1, Math.max(0, x));
  if (tTarget <= 0) return 0;
  if (tTarget >= 1) return 1;
  let t = tTarget;
  for (let i = 0; i < 8; i++) {
    const xEst = s(t, 0.16, 0.3);
    const dx = d(t, 0.16, 0.3);
    if (Math.abs(dx) < 1e-6) break;
    t -= (xEst - tTarget) / dx;
    t = Math.min(1, Math.max(0, t));
  }
  let lo = 0;
  let hi = 1;
  t = tTarget;
  for (let i = 0; i < 8; i++) {
    const xEst = s(t, 0.16, 0.3);
    if (Math.abs(xEst - tTarget) < 1e-6) break;
    if (xEst < tTarget) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return s(t, 1, 1);
}

describe("cubicBezier", () => {
  test("ends at 0 and 1; linear is the identity; ease-in-out is symmetric", () => {
    const linear = cubicBezier(0, 0, 1, 1);
    const inOut = cubicBezier(0.65, 0, 0.35, 1);
    for (const x of [0, 0.1, 0.37, 0.5, 0.9, 1]) expect(linear(x)).toBeCloseTo(x, 6);
    expect(inOut(0)).toBe(0);
    expect(inOut(1)).toBe(1);
    expect(inOut(0.5)).toBeCloseTo(0.5, 6);
    for (const x of [0.1, 0.25, 0.4]) expect(inOut(x) + inOut(1 - x)).toBeCloseTo(1, 6);
    expect(inOut(0.1)).toBeLessThan(0.1); // slow start
  });

  test("the rail's curve: within 0.011 of the old solver everywhere (under 0.18 px of its 16 px travel, 1.1% opacity)", () => {
    const rail = cubicBezier(0.16, 1, 0.3, 1);
    let worst = 0;
    for (let i = 0; i <= 2000; i++) worst = Math.max(worst, Math.abs(rail(i / 2000) - oldRailEase(i / 2000)));
    expect(worst).toBeLessThan(0.011);
  });
});

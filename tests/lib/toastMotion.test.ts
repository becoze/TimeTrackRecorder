// The toast's own motion (V3.2 T50): the springs written as CSS `linear()` curves, and the values
// ToastHost reads.
import { describe, expect, test } from "vitest";
import { springEasing } from "../../src/lib/motion/springEasing";
import { toastMotionCssVars } from "../../src/lib/motion/toastMotion";

const points = (easing: string) =>
  easing
    .slice("linear(".length, -1)
    .split(", ")
    .map(Number);

describe("a spring as a CSS easing", () => {
  test("runs from 0 to 1, one point per frame, and its duration matches the points", () => {
    const { easing, ms } = springEasing({ stiffness: 320, damping: 36, mass: 1 });
    const p = points(easing);
    expect(p[0]).toBe(0);
    expect(p[p.length - 1]).toBe(1);
    expect(ms).toBe(Math.round(((p.length - 1) * 1000) / 60));
  });

  test("a settling spring (320 / 36) never passes the target; a springier one (520 / 30) overshoots", () => {
    expect(Math.max(...points(springEasing({ stiffness: 320, damping: 36, mass: 1 }).easing))).toBeLessThanOrEqual(1);
    expect(Math.max(...points(springEasing({ stiffness: 520, damping: 30, mass: 1 }).easing))).toBeGreaterThan(1.02);
  });

  test("a spring that never settles still ends, at 3s", () => {
    const { ms } = springEasing({ stiffness: 100, damping: 0, mass: 1 });
    expect(ms).toBe(3000);
  });
});

describe("the toast's motion values", () => {
  test("the card moves as sonner does: 400ms, ease; the tile and the glyph pop on their springs, later", () => {
    const v = toastMotionCssVars();
    expect(v["--toast-card-ms"]).toBe("400ms");
    expect(v["--toast-card-ease"]).toBe("ease");
    expect(v["--toast-tile-delay"]).toBe("240ms");
    expect(v["--toast-glyph-delay"]).toBe("320ms");
    expect(v["--toast-tile-from"]).toBe("0.85");
    expect(v["--toast-glyph-from"]).toBe("0.4");
    expect(v["--toast-tile-ease"]).toMatch(/^linear\(0, /);
    expect(v["--toast-glyph-ease"]).toMatch(/^linear\(0, /);
    expect(Number.parseInt(v["--toast-glyph-ms"])).toBeGreaterThan(200);
  });
});

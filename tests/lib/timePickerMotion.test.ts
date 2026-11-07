// The time picker's motion (V3.4 T52 Q7): rare-ui's springs, the lean while parting, and the CSS
// curves for the icon morph and the mode button's pop.
import { describe, expect, test } from "vitest";
import { swayFor, timePickerMotionCssVars, timePickerSprings } from "../../src/lib/motion/timePickerMotion";

describe("the time picker's motion", () => {
  test("runs on rare-ui's springs", () => {
    expect(timePickerSprings.split).toEqual({ stiffness: 200, damping: 28, mass: 1 });
    expect(timePickerSprings.grow).toEqual({ stiffness: 250, damping: 31, mass: 1 });
    expect(timePickerSprings.sway).toEqual({ stiffness: 200, damping: 24, mass: 1 });
    expect(timePickerSprings.shake).toEqual({ stiffness: 700, damping: 9, mass: 1 });
  });

  test("digits lean with the parting's speed, at most 3px either way", () => {
    expect(swayFor(0)).toBe(0);
    expect(swayFor(4.375)).toBeCloseTo(1.5);
    expect(swayFor(100)).toBe(3);
    expect(swayFor(-100)).toBe(-3);
  });

  test("the icon morph and the pop are springs written as CSS curves", () => {
    const v = timePickerMotionCssVars();
    expect(v["--icon-morph-ease"].startsWith("linear(0, ")).toBe(true);
    expect(v["--icon-morph-ms"]).toMatch(/^\d+ms$/);
    expect(v["--tp-pop-ease"].startsWith("linear(0, ")).toBe(true);
    expect(v["--tp-pop-from"]).toBe("0.4");
  });
});

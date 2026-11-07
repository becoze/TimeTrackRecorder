// The field pickers' motion (V3.4 T52 Q7, shared with T53): rare-ui's springs, the lean while parting, and the CSS
// curves for the icon morph and the mode button's pop.
import { describe, expect, test } from "vitest";
import { datePickerMotionCssVars, pickerMotionCssVars, pickerSprings, swayFor } from "../../src/lib/motion/pickerMotion";

describe("the field pickers' motion", () => {
  test("runs on rare-ui's springs", () => {
    expect(pickerSprings.split).toEqual({ stiffness: 200, damping: 28, mass: 1 });
    expect(pickerSprings.grow).toEqual({ stiffness: 250, damping: 31, mass: 1 });
    expect(pickerSprings.sway).toEqual({ stiffness: 200, damping: 24, mass: 1 });
    expect(pickerSprings.shake).toEqual({ stiffness: 700, damping: 9, mass: 1 });
  });

  test("digits lean with the parting's speed, at most 3px either way", () => {
    expect(swayFor(0)).toBe(0);
    expect(swayFor(4.375)).toBeCloseTo(1.5);
    expect(swayFor(100)).toBe(3);
    expect(swayFor(-100)).toBe(-3);
  });

  test("the icon morph and the pop are springs written as CSS curves", () => {
    const v = pickerMotionCssVars();
    expect(v["--icon-morph-ease"].startsWith("linear(0, ")).toBe(true);
    expect(v["--icon-morph-ms"]).toMatch(/^\d+ms$/);
    expect(v["--picker-pop-ease"].startsWith("linear(0, ")).toBe(true);
    expect(v["--picker-pop-from"]).toBe("0.4");
  });

  test("the date picker's slide and paging are springs written as CSS curves", () => {
    const v = datePickerMotionCssVars();
    expect(v["--dp-slide-ease"].startsWith("linear(0, ")).toBe(true);
    expect(v["--dp-page-ease"].startsWith("linear(0, ")).toBe(true);
    expect(v["--dp-slide-ms"]).toMatch(/^\d+ms$/);
    expect(v["--dp-page-ms"]).toMatch(/^\d+ms$/);
  });
});

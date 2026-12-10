// The open box's place (V3.4 T53 E1; moved from datePicker.test.ts for T56, unchanged).
import { describe, expect, test } from "vitest";
import { boxShift, bubbleAbove, bubbleAt, groupStart, keepInside } from "../../src/lib/layout/floatBox";

describe("where the open box goes", () => {
  const area = { top: 0, bottom: 800 };

  test("with room it grows down from the field", () => {
    expect(boxShift({ top: 100 }, area, 288)).toBe(0);
  });

  test("near the bottom it moves up, just enough", () => {
    expect(boxShift({ top: 600 }, area, 288)).toBe(-88);
  });

  test("it never moves past the area's top", () => {
    expect(boxShift({ top: 20 }, { top: 0, bottom: 200 }, 288)).toBe(-20);
  });
});

describe("which side a bubble goes (T57)", () => {
  const area = { top: 0, bottom: 600 };

  test("below when it fits", () => {
    expect(bubbleAbove({ top: 100, bottom: 132 }, area, 80, 8)).toBe(false);
  });

  test("above when only that fits, as at an editor's foot", () => {
    expect(bubbleAbove({ top: 540, bottom: 572 }, area, 80, 8)).toBe(true);
  });

  test("preferring above (an editor's foot): above when it fits, else below", () => {
    expect(bubbleAbove({ top: 300, bottom: 332 }, area, 80, 8, "above")).toBe(true);
    expect(bubbleAbove({ top: 40, bottom: 72 }, area, 80, 8, "above")).toBe(false);
  });

  test("neither fits: the side with more room", () => {
    const small = { top: 0, bottom: 200 };
    expect(bubbleAbove({ top: 120, bottom: 152 }, small, 160, 8)).toBe(true);
    expect(bubbleAbove({ top: 20, bottom: 52 }, small, 160, 8)).toBe(false);
  });
});

describe("a group around a button (T57 Update Q15)", () => {
  test("centred on the button, or ending at its right edge", () => {
    expect(groupStart(24, 80, "center")).toBe(-28);
    expect(groupStart(24, 48, "center")).toBe(-12);
    expect(groupStart(24, 80, "end")).toBe(-56);
  });

  test("or starting at it, the trash still (`start`, the station menus, V3.4 T70 Q6)", () => {
    expect(groupStart(24, 80, "start")).toBe(0);
  });

  test("pushed back inside its area, one unit from the edge", () => {
    const panel = { left: 0, right: 400 };
    // A trash 16px from the panel's right edge (left at 360): moved left to stay 8px inside.
    expect(keepInside(-28, 80, 360, panel, 8)).toBe(-48);
    // A trash 16px from the left edge: moved right.
    expect(keepInside(-28, 80, 16, panel, 8)).toBe(-8);
    // Room on both sides: untouched.
    expect(keepInside(-28, 80, 200, panel, 8)).toBe(-28);
  });

  test("an area narrower than the span keeps its left edge", () => {
    expect(keepInside(-28, 80, 20, { left: 0, right: 60 }, 8)).toBe(-12);
  });
});

describe("the join bubble's place (V3.4 T76): inside the canvas, opening from the press", () => {
  const area = { width: 600, height: 400 };
  const box = { width: 120, height: 56 };

  test("right of the press and above it, revealed from its left edge", () => {
    expect(bubbleAt({ x: 100, y: 200 }, box, area, 16, 8)).toEqual({ left: 116, top: 144, origin: 0 });
  });

  test("at the right edge it moves left, inside the canvas, revealed from the press", () => {
    const at = bubbleAt({ x: 560, y: 200 }, box, area, 16, 8);
    expect(at.left + box.width).toBe(592);
    expect(at.origin).toBe(560 - at.left);
  });

  test("near the top it goes below the press", () => {
    expect(bubbleAt({ x: 100, y: 30 }, box, area, 16, 8).top).toBe(46);
  });
});

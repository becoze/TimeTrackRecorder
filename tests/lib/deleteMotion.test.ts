// The delete button's motion numbers (V3.4 T57 Q12): rare-ui's, and all instant under reduced motion.
import { describe, expect, test } from "vitest";
import { DELETE_MS, deleteMotionCssVars, LID_OPEN_DEG, openTrash, TRASH_GEOMETRY } from "../../src/lib/motion/deleteMotion";

describe("delete button motion", () => {
  test("rare-ui's durations and lid turn", () => {
    const v = deleteMotionCssVars(false);
    expect(v["--del-open-ms"]).toBe(`${DELETE_MS.open}ms`);
    expect(v["--del-lid-ms"]).toBe("600ms");
    expect(v["--del-in-delay"]).toBe("140ms");
    expect(v["--del-stagger"]).toBe("70ms");
    expect(v["--del-lid-open"]).toBe(`${LID_OPEN_DEG}deg`);
    expect(v["--del-ease"]).toBe("cubic-bezier(0.32, 0.72, 0, 1)");
    expect(Number.parseInt(v["--del-press-ms"], 10)).toBeGreaterThan(0);
  });

  test("the open trash: the lid dropped to centre the glyph, the body squashed to keep the gap (Q17)", () => {
    const pose = openTrash(-30, 1.5);
    expect(pose.drop).toBeCloseTo(4.73, 2);
    expect(pose.bodyScale).toBeCloseTo(0.53, 2);
    const rareUi = openTrash(-35, 1.5);
    expect(rareUi.drop).toBeCloseTo(5.52, 2);
    expect(rareUi.bodyScale).toBeCloseTo(0.44, 2);
    expect(deleteMotionCssVars(false)["--del-lid-drop"]).toBe("4.73px");
  });

  test("the canvas trash opens by its own lid and body (V3.4 T70 Q16)", () => {
    const pose = openTrash(-30, 1.5, TRASH_GEOMETRY.canvas);
    expect(pose.drop).toBeCloseTo(3.8, 2);
    expect(pose.bodyScale).toBeCloseTo(0.56, 2);
    const v = deleteMotionCssVars(false, "canvas");
    expect(v["--del-lid-drop"]).toBe("3.80px");
    expect(v["--del-lid-origin"]).toBe("3px 4.5px");
    expect(v["--del-body-origin"]).toBe("8px 14px");
    expect(deleteMotionCssVars(false)["--del-lid-origin"]).toBe("2px 4px");
    expect(deleteMotionCssVars(false)["--del-body-origin"]).toBe("8px 15px");
  });

  test("reduced motion: every duration 0", () => {
    const v = deleteMotionCssVars(true);
    for (const [k, val] of Object.entries(v)) if (k.endsWith("-ms") || k.endsWith("-delay") || k === "--del-stagger") expect(val).toBe("0ms");
  });
});

// The property editor's motion as CSS variables (V3.4 T59, check CHK-2).
import { describe, expect, test } from "vitest";
import { deleteMotionCssVars } from "../../src/lib/motion/deleteMotion";
import { editorMotionCssVars } from "../../src/lib/motion/editorMotion";

describe("editor motion", () => {
  test("the fold, grow, fade, turn and recolour times on the delete's curve", () => {
    const vars = editorMotionCssVars(false);
    expect(vars).toMatchObject({
      "--ed-fold-ms": "420ms",
      "--ed-grow-ms": "300ms",
      "--ed-fade-ms": "200ms",
      "--ed-turn-ms": "300ms",
      "--ed-recolour-ms": "400ms",
    });
    expect(vars["--ed-ease"]).toBe(deleteMotionCssVars(false)["--del-ease"]);
  });

  test("reduced motion: every duration 0", () => {
    const durations = Object.entries(editorMotionCssVars(true)).filter(([k]) => k.endsWith("-ms"));
    expect(durations).toHaveLength(5);
    for (const [, v] of durations) expect(v).toBe("0ms");
  });
});

// Text on an activity's colour (V3.4 T59 Q8): Ink or Paper by contrast, for every swatch.
import { describe, expect, test } from "vitest";
import { COLOUR_CYCLE } from "../../src/lib/timeline/colourCycle";
import { contrast, luminance, onColourOf } from "../../src/lib/timeline/onColour";

// The tokens' Ink and Paper (style.md §5).
const INK = "#1a1a18";
const PAPER = "#f4f1ea";

describe("luminance and contrast", () => {
  test("black and white are the ends; three digits read as six", () => {
    expect(luminance("#000")).toBe(0);
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
    expect(contrast("#000000", "#fff")).toBeCloseTo(21, 5);
  });
});

describe("Ink or Paper on a colour (Q14)", () => {
  test("Paper wherever it reaches 3:1, else Ink; every pick at least 3:1 (large text)", () => {
    for (const hex of COLOUR_CYCLE) {
      const pick = onColourOf(hex, PAPER);
      expect(pick).toBe(contrast(hex, PAPER) >= 3 ? "paper" : "ink");
      expect(contrast(hex, pick === "ink" ? INK : PAPER)).toBeGreaterThanOrEqual(3);
    }
  });

  test("Paper on five: Violet, Royal blue, Purple-magenta, Lavender, Dark grey", () => {
    const paper = COLOUR_CYCLE.filter((hex) => onColourOf(hex, PAPER) === "paper");
    expect(paper).toEqual(["#C540B5", "#A66FF0", "#8D4CE3", "#4670F6", "#4E4E4E"]);
    expect(onColourOf("#F7D550", PAPER)).toBe("ink");
  });

  test("no colour takes Ink", () => {
    expect(onColourOf(null, PAPER)).toBe("ink");
  });
});

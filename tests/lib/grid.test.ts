// The app grid (V3.2 T25): snapping and block stretch, and that the maths matches the CSS tokens.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { GAP_PX, GRID_PX, snapDown, stretchToSlot } from "../../src/lib/layout/grid";

describe("snapDown", () => {
  test("rounds down to the line at or before", () => {
    expect([0, 15, 16, 17, 703, 704].map((px) => snapDown(px))).toEqual([0, 0, 16, 16, 688, 704]);
  });

  test("sub-pixel noise just under a line counts as on it", () => {
    expect(snapDown(703.9999)).toBe(704);
    expect(snapDown(703.9)).toBe(688);
  });
});

describe("stretchToSlot", () => {
  test("visible size is 16n − 8, the smallest that holds the content", () => {
    expect([1, 8, 9, 24, 25, 40, 41, 52].map((h) => stretchToSlot(h))).toEqual([8, 8, 24, 24, 40, 40, 56, 56]);
  });

  test("stretching twice equals stretching once (no growth on re-measure)", () => {
    for (let h = 0; h <= 200; h += 0.5) {
      const once = stretchToSlot(h);
      expect(stretchToSlot(once)).toBe(once);
    }
  });

  test("sub-pixel noise just over a size does not add a square", () => {
    expect(stretchToSlot(40.0004)).toBe(40);
  });
});

test("the constants match --grid and --gap (one unit) in tokens.css", () => {
  const css = readFileSync("src/styles/tokens.css", "utf8");
  expect(css).toContain(`--grid: ${GRID_PX}px;`);
  expect(css).toContain(`--unit: ${GAP_PX}px;`);
  expect(css).toContain("--u-1: var(--unit);");
  expect(css).toContain("--gap: var(--u-1);");
});

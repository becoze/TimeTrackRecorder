// Canvas colours come only from tokens; axis hour labels load in top → bottom (V3.3 T41).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { buildLoadInRoster, createAxisLoadIn } from "../../../src/lib/timeline/canvasKit/axisLoadIn";
import { CANVAS_TOKENS, readCanvasColours } from "../../../src/lib/timeline/canvasKit/colours";
import { TEST_TOKENS, stubTokens } from "../../support/canvas";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("canvas colours", () => {
  test("every canvas token is defined in tokens.css (a missing token fails here, not on screen)", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../../../src/styles/tokens.css"), "utf8");
    for (const token of [...Object.values(CANVAS_TOKENS), "--font-sans"]) {
      expect(css, token).toMatch(new RegExp(`${token}\\s*:`));
    }
  });

  test("reads each colour from the root; null while any token is still empty", () => {
    stubTokens();
    expect(readCanvasColours()).toMatchObject({ bg: TEST_TOKENS["--color-bg"], select: TEST_TOKENS["--timeline-select"] });
    stubTokens({ ...TEST_TOKENS, "--timeline-ghost": "" });
    expect(readCanvasColours()).toBeNull();
  });
});

describe("axis load-in", () => {
  test("roster: labels in view, top → bottom, one step apart", () => {
    const roster = buildLoadInRoster({
      days: [
        { index: 4, top: -600 },
        { index: 5, top: 600 },
      ],
      hourH: 50,
      step: 6,
      cssH: 800,
      labelKey: (d, h) => `${d}|${h}`,
    });
    expect([...roster.entries()]).toEqual([
      ["4|12", 0],
      ["4|18", 1],
      ["5|0", 2],
    ]);
  });

  test("slots: shown when idle; outside the roster hidden while active; shown again once over", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    const loadIn = createAxisLoadIn();
    expect(loadIn.slot("x")).toEqual({ opacity: 1, dy: 0 });
    loadIn.start(new Map([["a", 0]]));
    expect(loadIn.isActive()).toBe(true);
    expect(loadIn.slot("missing").opacity).toBe(0);
    expect(loadIn.slot("a").opacity).toBeLessThan(1);
    now.mockReturnValue(1_000_000);
    expect(loadIn.slot("missing")).toEqual({ opacity: 1, dy: 0 });
    expect(loadIn.isActive()).toBe(false);
  });
});

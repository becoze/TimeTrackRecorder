// The app grid (V3.2 T25): snapping and block stretch, and that the maths matches the CSS tokens.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { GAP_PX, GRID_PX, lineAtOrBefore, placePopup, snapDown, stretchToSlot, unscaled } from "../../src/lib/layout/grid";

test("a clock menu sits left of the card, clear of both buttons even near the window edge", () => {
  const options = {
    anchor: { left: 960, top: 56, right: 1264, bottom: 152 },
    frame: { left: 0, top: 0, right: 1280, bottom: 800 },
    size: { width: 320, height: 531 }, origin: { x: 0, y: 0 },
    align: "beside" as const,
  };
  expect(placePopup(options)).toEqual({ left: 624, top: 64, right: 944, bottom: 608 });
  const narrow = placePopup({ ...options, anchor: { left: 8, top: 56, right: 368, bottom: 152 },
    frame: { ...options.frame, right: 384 } });
  expect(narrow.top).toBe(160);
  expect(narrow.left).toBeGreaterThanOrEqual(0);
  expect(narrow.right).toBeLessThanOrEqual(384);
});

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

describe("lineAtOrBefore", () => {
  test("lines run from the origin, so scrolled content keeps its own lines", () => {
    expect(lineAtOrBefore(70, 0)).toBe(64);
    expect(lineAtOrBefore(70, -5)).toBe(59);
    expect(lineAtOrBefore(59, -5)).toBe(59);
  });
});

describe("placePopup", () => {
  const frame = { left: 0, top: 0, right: 1280, bottom: 800 };
  const origin = { x: 0, y: 0 };
  // A 24px button whose box sits off the lines.
  const anchor = { left: 1100, top: 101, right: 1190, bottom: 125 };
  const size = { width: 270, height: 150 };

  test("below: top on the first line at least one gap under the anchor; width rounds down, height up", () => {
    const box = placePopup({ anchor, size, align: "end", frame, origin });
    expect(box.top).toBe(144); // 125 + 8 = 133 → 144
    expect([box.right - box.left, box.bottom - box.top]).toEqual([256, 160]); // width down, height up
  });

  test("end-aligned: right edge on the line at or right of the anchor's", () => {
    expect(placePopup({ anchor, size, align: "end", frame, origin }).right).toBe(1200);
  });

  test("centred and fit to content (V3.4 T67 Q33): width rounds up, its middle on the line nearest the anchor's, kept in the frame", () => {
    const split = { left: 1100, top: 101, right: 1141, bottom: 125 }; // the Sort button: 24 + 1 + 16
    const box = placePopup({ anchor: split, size: { width: 170, height: 72 }, align: "centre", frame, origin, fit: true });
    expect([box.left, box.right - box.left]).toEqual([1040, 176]); // 170 → 176; middle 1128, the anchor's 1120.5
    // Heights to 8px units: two rows and three rows keep the same 6px under the last row (90 → 96, 114 → 120).
    const tall = (height: number) => placePopup({ anchor: split, size: { width: 170, height }, align: "centre", frame, origin, fit: true });
    expect([90, 114].map((height) => tall(height).bottom - tall(height).top - height)).toEqual([6, 6]);
    const edge = placePopup({ anchor: { ...split, left: 1250, right: 1275 }, size: { width: 170, height: 72 }, align: "centre", frame, origin, fit: true });
    expect(edge.right).toBeLessThanOrEqual(1280);
    expect(edge.left % 16).toBe(0);
  });

  test("start-aligned: left edge on the line at or left of the anchor's", () => {
    const box = placePopup({ anchor: { ...anchor, left: 101, right: 200 }, size, align: "start", frame, origin });
    expect(box.left).toBe(96);
  });

  test("near the bottom it flips above: bottom on the line at least one gap over the anchor", () => {
    const low = { left: 1100, top: 701, right: 1190, bottom: 725 };
    const box = placePopup({ anchor: low, size, align: "end", frame, origin });
    expect(box.bottom).toBe(688); // 701 − 8 = 693 → 688
    expect(box.top).toBe(528);
  });

  test("no room above either: it stays below", () => {
    const short = { ...frame, bottom: 300 };
    const box = placePopup({ anchor: { ...anchor, top: 141, bottom: 165 }, size, align: "end", frame: short, origin });
    expect(box.top).toBe(176);
  });

  test("end-aligned that runs out on the left flips to start", () => {
    const box = placePopup({ anchor: { left: 20, top: 101, right: 100, bottom: 125 }, size, align: "end", frame, origin });
    expect(box.right - box.left).toBe(256);
    expect(box.left).toBe(16);
  });

  test("start-aligned that runs out on the right flips to end", () => {
    const box = placePopup({ anchor: { left: 1150, top: 101, right: 1250, bottom: 125 }, size, align: "start", frame, origin });
    expect(box.right).toBe(1264);
  });

  test("a scrolled origin moves every line with the content", () => {
    const box = placePopup({ anchor, size, align: "end", frame, origin: { x: 0, y: -5 } });
    expect(box.top).toBe(139);
  });

  test("a point anchor (zero size) places like a box", () => {
    const pt = { left: 300, top: 200, right: 300, bottom: 200 };
    const box = placePopup({ anchor: pt, size: { width: 192, height: 88 }, align: "start", frame, origin });
    expect([box.left, box.top, box.right, box.bottom]).toEqual([288, 208, 480, 304]);
  });
});

test("the constants match --grid and --gap (one unit) in tokens.css", () => {
  const css = readFileSync("src/styles/tokens.css", "utf8");
  expect(css).toContain(`--grid: ${GRID_PX}px;`);
  expect(css).toContain(`--unit: ${GAP_PX}px;`);
  expect(css).toContain("--u-1: var(--unit);");
  expect(css).toContain("--gap: var(--u-1);");
});

describe("unscaled (V3.4 T67 Q33)", () => {
  test("a pop-up mid pop (85%) is sized as it will rest; untransformed, as it is", () => {
    expect(unscaled({ width: 170, height: 68 }, { a: 0.85, b: 0, c: 0, d: 0.85 })).toEqual({ width: 200, height: 80 });
    expect(unscaled({ width: 170, height: 68 }, null)).toEqual({ width: 170, height: 68 });
  });
});

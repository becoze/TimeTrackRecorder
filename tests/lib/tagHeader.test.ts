import { expect, test } from "vitest";
import { tagHeaderFrames, tagHeaderTiming } from "../../src/lib/motion/tagHeader";

test("the Tag starts at its old centre and size and ends with undistorted text", () => {
  const large = { left: 224, top: 208, width: 200, height: 72 };
  const small = { left: 100, top: 60, width: 160, height: 48 };
  const { transform, text } = tagHeaderFrames(large, small, true, 4 / 3);
  expect(transform[0]).toBe("translate(144px, 160px) scale(1.25, 1.5)");
  expect(transform[transform.length - 1]).toBe("translate(0px, 0px) scale(1, 1)");
  for (const [i, frame] of transform.entries()) {
    const [x, y] = scales(frame);
    const [tx, ty] = scales(text[i]);
    expect(x * tx).toBeCloseTo(y * ty);
  }
  const closing = tagHeaderFrames(small, large, false, 3 / 4);
  expect(closing.transform[closing.transform.length - 1]).toBe(transform[transform.length - 1]);
  expect(tagHeaderTiming(false).duration).toBeLessThan(tagHeaderTiming(true).duration);
});

function scales(frame: string) {
  return frame.split("scale(")[1].slice(0, -1).split(", ").map(Number);
}

test("the toggle stays centred and travels by the header difference regardless of list length", () => {
  const collapsed = { left: 24, top: 448, width: 648, height: 40 };
  const expanded = { ...collapsed, top: 160, height: 5320 };
  const opening = tagHeaderFrames(collapsed, expanded, true);
  const closing = tagHeaderFrames(expanded, collapsed, false);
  expect(opening.text).toEqual([]);
  expect(opening.transform[0]).toBe("translate(0px, 288px) scale(1, 1)");
  expect(closing.transform[0]).toBe("translate(0px, -288px) scale(1, 1)");
  for (const frame of [...opening.transform, ...closing.transform]) {
    expect(frame).toMatch(/^translate\(0px, .+px\) scale\(1, 1\)$/);
  }
});

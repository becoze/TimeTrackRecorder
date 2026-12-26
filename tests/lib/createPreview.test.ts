import { expect, test } from "vitest";
import { createPreviewFrame } from "../../src/lib/motion/createPreview";

test("Draw holds once all the way to the end station", () => {
  const at = (ms: number) => createPreviewFrame("draw", ms);
  expect(at(0)).toMatchObject({ held: false, start: false, end: false });
  expect(at(300)).toMatchObject({ held: true, start: true, progress: 0 });
  expect(at(1600)).toMatchObject({ held: true, progress: 0.5, end: false });
  expect(at(2400)).toMatchObject({ held: true, progress: 1, end: false });
  expect(at(2560)).toMatchObject({ held: false, end: true, pulse: 1 });
  expect(at(3500)).toBeNull();
});

test("Precision releases the first station before moving and clicks again at the end", () => {
  const at = (ms: number) => createPreviewFrame("precision", ms);
  expect(at(0)).toMatchObject({ held: false, start: false, end: false, pulse: 0 });
  expect(at(300)).toMatchObject({ held: true, start: true, progress: 0 });
  expect(at(800)).toMatchObject({ held: false, progress: 0, pulse: 1 });
  expect(at(1940)).toMatchObject({ held: false, progress: 0.5, end: false });
  expect(at(2700)).toMatchObject({ held: true, progress: 1, end: false });
  expect(at(3200)).toMatchObject({ held: false, progress: 1, end: true, pulse: 1 });
  expect(at(4100)).toBeNull();
});

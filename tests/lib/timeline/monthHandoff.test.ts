// Characterization (V3.3 T43 Step 0): the month spiral → day rail hand-off maths, moved out of
// MonthSpiralPicker unchanged. The capture runs with Reduce motion (no hand-off), so these tests
// are the only machine guard on it.
import { describe, expect, test } from "vitest";
import {
  calloutFrame,
  calloutPath,
  dropFrame,
  easeOutCubic,
  HANDOFF_STEP_MS,
  monthFrame,
  monthPath,
  slideFrame,
  stepDone,
  stepEase,
  type FlyPath,
} from "../../../src/lib/timeline/monthHandoff";

const path: FlyPath = { x0: 300, y0: 200, font0: 40, x1: 520, y1: 410, font1: 22, opacity0: 0.9, opacity1: 0.5 };

describe("month hand-off maths", () => {
  test("step timings and the ease curve (clamped to 0..1)", () => {
    expect(HANDOFF_STEP_MS).toEqual({ prep: 72, anim1: 288, anim2: 312, anim3: 240 });
    expect([-1, 0, 0.25, 0.5, 1, 2].map(easeOutCubic)).toEqual([0, 0, 0.578125, 0.875, 1, 1]);
  });

  test("a step's eased progress, and when it is done", () => {
    expect(stepEase("anim1", 0)).toBe(0);
    expect(stepEase("anim1", 144)).toBe(0.875);
    expect(stepEase("anim1", 1000)).toBe(1);
    expect(stepEase("anim3", 60)).toBe(0.578125);
    expect([71, 72].map((t) => stepDone("prep", t))).toEqual([false, true]);
    expect([311, 312].map((t) => stepDone("anim2", t))).toEqual([false, true]);
  });

  test("anim1 slides across at the start height; anim2 drops and resizes at the start opacity", () => {
    expect(slideFrame(path, 0.5)).toEqual({ left: 410, top: 200 });
    expect(dropFrame(path, 0.5)).toEqual({ left: 520, top: 305, fontPx: 31, opacity: 0.9 });
    expect(dropFrame(path, 1)).toEqual({ left: 520, top: 410, fontPx: 22, opacity: 0.9 });
  });

  test("anim3: the callout slides in 36px from the right, the month rises 14px; both fade in", () => {
    const call = calloutPath({ left: 200, top: 100, width: 60, height: 30 });
    const mon = monthPath({ left: 210, top: 140, width: 40, height: 20 });
    expect(call).toEqual({ x0: 236, x1: 200, y1: 115 });
    expect(mon).toEqual({ x1: 230, y1: 150, y0: 164 });
    expect(calloutFrame(call, 0.5)).toEqual({ left: 218, top: 115, opacity: 0.5 });
    expect(monthFrame(mon, 0.5)).toEqual({ left: 230, top: 157, opacity: 0.5 });
  });
});

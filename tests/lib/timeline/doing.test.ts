// Doing rules (V3.3 T48): who may start Doing, and the selected activity's mini menu.
import { describe, expect, test } from "vitest";
import { canStartDoing, hasStarted, keptBend } from "../../../src/lib/timeline/doing";

const NOW = new Date("2026-01-01T12:00:00.000Z");
const PAST = "2026-01-01T11:00:00.000Z";
const FUTURE = "2026-01-01T13:00:00.000Z";

describe("hasStarted", () => {
  test("at or before now", () => {
    expect([hasStarted(PAST, NOW), hasStarted(NOW.toISOString(), NOW), hasStarted(FUTURE, NOW)]).toEqual([true, true, false]);
  });
});

describe("canStartDoing (QA-N19)", () => {
  test("started and outside a plan; not a future activity, not a plan member", () => {
    expect(canStartDoing({ start_at: PAST }, { inPlan: false, now: NOW })).toBe(true);
    expect(canStartDoing({ start_at: NOW.toISOString() }, { inPlan: false, now: NOW })).toBe(true);
    expect(canStartDoing({ start_at: FUTURE }, { inPlan: false, now: NOW })).toBe(false);
    expect(canStartDoing({ start_at: PAST }, { inPlan: true, now: NOW })).toBe(false);
  });
});

describe("keptBend (V3.4 T62 Q33b, T74 Q18)", () => {
  const start = "2026-01-01T09:00:00.000Z";
  const at = (min: number) => Date.parse(start) + min * 60_000;
  const line = { start_at: start, start_col: 0, end_col: 2, turn_min: null };

  test("a turned Line with no stored bend: the middle up to the end given, whole minutes", () => {
    expect(keptBend(line, at(120))).toEqual({ turn_min: 60 });
    expect(keptBend(line, at(45))).toEqual({ turn_min: 23 }); // 22.5 rounds up
  });

  test("nothing for a stored bend, a straight Line or one not placed", () => {
    expect(keptBend({ ...line, turn_min: 20 }, at(120))).toEqual({});
    expect(keptBend({ ...line, end_col: 0 }, at(120))).toEqual({});
    expect(keptBend({ ...line, start_col: null }, at(120))).toEqual({});
  });
});

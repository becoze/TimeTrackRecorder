// Doing rules (V3.3 T48): who may start Doing, and the selected activity's mini menu.
import { describe, expect, test } from "vitest";
import { DOING_END, canStartDoing, doingMenu, hasStarted } from "../../../src/lib/timeline/doing";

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

describe("doingMenu", () => {
  test("play on a started activity outside a plan (Line, Dot, exactly now)", () => {
    expect(doingMenu({ start_at: PAST, end_at: FUTURE }, { inPlan: false, now: NOW })).toEqual(["play"]);
    expect(doingMenu({ start_at: PAST, end_at: PAST }, { inPlan: false, now: NOW })).toEqual(["play"]);
    expect(doingMenu({ start_at: NOW.toISOString(), end_at: FUTURE }, { inPlan: false, now: NOW })).toEqual(["play"]);
  });

  test("nothing on a future activity or a plan member that isn't Doing", () => {
    expect(doingMenu({ start_at: FUTURE, end_at: FUTURE }, { inPlan: false, now: NOW })).toEqual([]);
    expect(doingMenu({ start_at: PAST, end_at: FUTURE }, { inPlan: true, now: NOW })).toEqual([]);
  });

  test("pause on any Doing, plan members and future starts included", () => {
    expect(doingMenu({ start_at: PAST, end_at: DOING_END }, { inPlan: false, now: NOW })).toEqual(["pause"]);
    expect(doingMenu({ start_at: PAST, end_at: DOING_END }, { inPlan: true, now: NOW })).toEqual(["pause"]);
    expect(doingMenu({ start_at: FUTURE, end_at: DOING_END }, { inPlan: false, now: NOW })).toEqual(["pause"]);
  });
});

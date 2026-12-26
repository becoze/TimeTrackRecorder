// The time picker's rules (V3.4 T52): value parsing, the draft, confirm / cancel, typing, keys and
// the stepped minute wheel.
import { describe, expect, test } from "vitest";
import {
  closePicker,
  durationValue,
  growShift,
  minuteRow,
  minuteRows,
  openPicker,
  restState,
  shouldAdvance,
  stepField,
  switchMode,
  toHm,
  toMinutes,
  typeDigits,
  withHours,
  withMinutes,
} from "../../src/lib/time/timePicker";

describe("the value", () => {
  test("reads HH:MM; empty or unreadable opens at 00:00", () => {
    expect(toMinutes("09:35")).toBe(575);
    expect(toMinutes("7:05")).toBe(425);
    expect(toMinutes(null)).toBe(0);
    expect(toMinutes("")).toBe(0);
    expect(toMinutes("nine")).toBe(0);
  });

  test("never goes past 23:59", () => {
    expect(toMinutes("24:00")).toBe(1439);
    expect(toHm(1440)).toBe("23:59");
    expect(toHm(-5)).toBe("00:00");
    expect(toHm(575)).toBe("09:35");
  });
});

describe("open, switch, close", () => {
  test("opening keeps the value as the draft, hours first", () => {
    expect(openPicker("09:35", "scroll")).toEqual({ mode: "scroll", draft: 575, field: "hours" });
    expect(openPicker(null, "type")).toEqual({ mode: "type", draft: 0, field: "hours" });
  });

  test("the mode button swaps Scroll and Type and keeps the draft; at Rest it does nothing", () => {
    const s = { mode: "scroll", draft: 600, field: "minutes" } as const;
    expect(switchMode(s)).toEqual({ ...s, mode: "type" });
    expect(switchMode({ ...s, mode: "type" })).toEqual(s);
    expect(switchMode(restState("10:00"))).toEqual(restState("10:00"));
  });

  test("confirm hands back a changed draft once; an unchanged one writes nothing", () => {
    const open = { ...openPicker("09:35", "type"), draft: 600 };
    expect(closePicker(open, "confirm", "09:35")).toEqual({ state: restState("10:00"), emit: "10:00" });
    expect(closePicker(openPicker("09:35", "type"), "confirm", "09:35").emit).toBeUndefined();
  });

  test("cancel keeps the value from before opening", () => {
    const open = { ...openPicker("09:35", "scroll"), draft: 600 };
    expect(closePicker(open, "cancel", "09:35")).toEqual({ state: restState("09:35") });
  });

  test("an empty picker closed still at 00:00 stays empty; set to a time, it takes it", () => {
    expect(closePicker(openPicker(null, "scroll"), "confirm", null)).toEqual({ state: restState(null) });
    const set = { ...openPicker(null, "type"), draft: 540 };
    expect(closePicker(set, "confirm", null).emit).toBe("09:00");
  });
});

describe("typing", () => {
  test("keeps digits only, the last two", () => {
    expect(typeDigits("0", "hours")).toEqual({ text: "0", value: 0, over: false });
    expect(typeDigits("1a7", "hours")).toEqual({ text: "17", value: 17, over: false });
    expect(typeDigits("123", "minutes")).toEqual({ text: "23", value: 23, over: false });
    expect(typeDigits("", "minutes")).toEqual({ text: "", value: 0, over: false });
  });

  test("over the field's maximum clamps and reports it, for the shake", () => {
    expect(typeDigits("25", "hours")).toEqual({ text: "23", value: 23, over: true });
    expect(typeDigits("75", "minutes")).toEqual({ text: "59", value: 59, over: true });
  });

  test("hours move on after two digits, or one that can't take a second (3–9)", () => {
    expect(shouldAdvance("1")).toBe(false);
    expect(shouldAdvance("2")).toBe(false);
    expect(shouldAdvance("3")).toBe(true);
    expect(shouldAdvance("09")).toBe(true);
    expect(shouldAdvance("")).toBe(false);
  });

  test("a segment sets its part of the draft", () => {
    expect(withHours(575, 14)).toBe(14 * 60 + 35);
    expect(withMinutes(575, 5)).toBe(9 * 60 + 5);
  });
});

describe("arrow keys", () => {
  test("hours move by 1 and wrap", () => {
    expect(stepField(23 * 60 + 10, "hours", 1, 5)).toBe(10);
    expect(stepField(10, "hours", -1, 5)).toBe(23 * 60 + 10);
  });

  test("minutes go to the next mark of the step and wrap inside the hour", () => {
    expect(stepField(9 * 60 + 37, "minutes", 1, 5)).toBe(9 * 60 + 40);
    expect(stepField(9 * 60 + 37, "minutes", -1, 5)).toBe(9 * 60 + 35);
    expect(stepField(9 * 60 + 40, "minutes", 1, 5)).toBe(9 * 60 + 45);
    expect(stepField(9 * 60 + 55, "minutes", 1, 5)).toBe(9 * 60);
    expect(stepField(9 * 60, "minutes", -1, 5)).toBe(9 * 60 + 55);
    expect(stepField(9 * 60 + 59, "minutes", 1, 1)).toBe(9 * 60);
  });
});

describe("the minute wheel", () => {
  test("has a row per step", () => {
    expect(minuteRows(5)).toBe(12);
    expect(minuteRows(1)).toBe(60);
  });

  test("a typed minute between marks sits on the nearest row", () => {
    expect(minuteRow(37, 5)).toBe(7);
    expect(minuteRow(38, 5)).toBe(8);
    expect(minuteRow(58, 5)).toBe(0);
    expect(minuteRow(37, 1)).toBe(37);
  });
});

describe("growing into the wheels near an edge", () => {
  const area = { top: 0, bottom: 600 };

  test("with room on both sides it grows evenly", () => {
    expect(growShift({ top: 200, bottom: 232 }, area, 64)).toBe(0);
  });

  test("too close to the top it moves down just enough; to the bottom, up", () => {
    expect(growShift({ top: 40, bottom: 72 }, area, 64)).toBe(24);
    expect(growShift({ top: 560, bottom: 592 }, area, 64)).toBe(-56);
  });
});

describe("elapsed time uses the same picker without a midnight boundary", () => {
  test.each([1, 90, 1440, 6000, 10080])("keeps %i minutes", n => {
    expect(durationValue(n, false)).toBe(n);
  });

  test("zero depends on the field, and a week is the exact upper bound", () => {
    expect(durationValue(0, true)).toBe(0);
    for (const n of [0, -1, 10081, 1.5, NaN]) expect(durationValue(n, false)).toBeNull();
    expect(durationValue(10081, true)).toBeNull();
  });

  test("accepts three-digit hours without changing typing for clocks", () => {
    expect(typeDigits("168", "hours", true).value).toBe(168);
    expect(typeDigits("169", "hours", true).over).toBe(true);
    expect(shouldAdvance("16", true)).toBe(false);
    expect(shouldAdvance("16")).toBe(true);
    expect(shouldAdvance("24", true)).toBe(true);
    expect(shouldAdvance("100", true)).toBe(true);
  });

  test("arrow keys stop at the last hour and do not wrap below zero", () => {
    expect(stepField(1380, "hours", 1, 1, true)).toBe(1440);
    expect(stepField(10080, "hours", 1, 1, true)).toBe(10080);
    expect(stepField(0, "hours", -1, 1, true)).toBe(0);
  });
});

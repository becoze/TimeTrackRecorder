// The longest gap a ghost offers to fill (V3.4 T80 Q7, Q22): Off, 1, 3, 6 or 9 hours, or any whole
// number from 1 to 24 from the box.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { GAP_LIMIT_OPTIONS, hoursFromBox, useGapLimit } from "../../src/composables/useGapLimit";

beforeEach(async () => {
  await freshDb();
});

describe("the setting", () => {
  test("9 hours before anything is stored", async () => {
    await useGapLimit().load();
    expect(useGapLimit().gapHours.value).toBe(9);
  });

  test("a save stores it; load reads it back, Off included", async () => {
    const { gapHours, setGapHours, load } = useGapLimit();
    await setGapHours(0);
    expect(await getSetting("gap_limit_hours")).toBe("0");
    gapHours.value = 9;
    await load();
    expect(gapHours.value).toBe(0);
    await setGapHours(14);
    expect(await getSetting("gap_limit_hours")).toBe("14");
  });

  test("anything else stored is 9", async () => {
    for (const raw of ["", "x", "25", "-1", "2.5"]) {
      await setSetting("gap_limit_hours", raw);
      await useGapLimit().load();
      expect(useGapLimit().gapHours.value).toBe(9);
    }
  });

  test("the choices: Off, 1, 3, 6, 9", () => {
    expect(GAP_LIMIT_OPTIONS.map((o) => [o.value, o.label])).toEqual([[0, "Off"], [1, "1"], [3, "3"], [6, "6"], [9, "9"]]);
  });
});

describe("leaving the box", () => {
  test("a whole number from 1 to 24 is taken as typed", () => {
    expect([hoursFromBox("1", 9), hoursFromBox("14", 9), hoursFromBox(" 24 ", 9)]).toEqual([1, 14, 24]);
  });

  test("outside it: the nearest allowed; a part of an hour: the nearest whole", () => {
    expect([hoursFromBox("0", 9), hoursFromBox("-3", 9), hoursFromBox("30", 9), hoursFromBox("4.4", 9)]).toEqual([1, 1, 24, 4]);
  });

  test("empty or not a number: back to the last value, Off too", () => {
    expect([hoursFromBox("", 6), hoursFromBox("  ", 0), hoursFromBox("abc", 14)]).toEqual([6, 0, 14]);
  });
});

// The open box's place (V3.4 T53 E1; moved from datePicker.test.ts for T56, unchanged).
import { describe, expect, test } from "vitest";
import { boxShift } from "../../src/lib/layout/floatBox";

describe("where the open box goes", () => {
  const area = { top: 0, bottom: 800 };

  test("with room it grows down from the field", () => {
    expect(boxShift({ top: 100 }, area, 288)).toBe(0);
  });

  test("near the bottom it moves up, just enough", () => {
    expect(boxShift({ top: 600 }, area, 288)).toBe(-88);
  });

  test("it never moves past the area's top", () => {
    expect(boxShift({ top: 20 }, { top: 0, bottom: 200 }, 288)).toBe(-20);
  });
});

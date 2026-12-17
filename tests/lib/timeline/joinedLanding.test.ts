// A Line put between two stations (V3.4 T80 Q12, R2): each end at its neighbour's own column and slot,
// the centre no better than another, so the Line joins both and looks as its ghost did.
import { describe, expect, test } from "vitest";
import { joinedLanding, newLineLanding, aimAt, type Occupant } from "../../../src/lib/timeline/lineColumns";

const span = { start: 600, end: 700 };
const at = (col: number, slot: number, start: number, end: number): Occupant => ({ col, slot, start, end });

describe("joinedLanding", () => {
  test("a side slot kept though the centre is free, where a drawn Line takes the centre", () => {
    const others = [at(0, 1, 500, 600), at(0, 1, 700, 800)];
    expect(joinedLanding(span, { col: 0, slot: 1 }, { col: 0, slot: 1 }, others)).toEqual({ startCol: 0, startSlot: 1, endCol: 0, endSlot: 1 });
    expect(newLineLanding(span, aimAt(0, 1), aimAt(0, 1), others)).toMatchObject({ startSlot: 0 });
  });

  test("two slots of one column: each end keeps its own", () => {
    expect(joinedLanding(span, { col: 1, slot: -1 }, { col: 1, slot: 1 }, [])).toEqual({ startCol: 1, startSlot: -1, endCol: 1, endSlot: 1 });
  });

  test("two columns", () => {
    expect(joinedLanding(span, { col: 2, slot: 1 }, { col: 0, slot: 0 }, [])).toEqual({ startCol: 2, startSlot: 1, endCol: 0, endSlot: 0 });
  });

  test("its place taken meanwhile: the nearest free slot, never on another Line", () => {
    expect(joinedLanding(span, { col: 0, slot: 0 }, { col: 0, slot: 0 }, [at(0, 0, 620, 680)])).toEqual({ startCol: 0, startSlot: -1, endCol: 0, endSlot: -1 });
  });
});

// A flat list's order (V3.4 T55): the drop place under the pointer, a move, an arrow-key nudge,
// and the rows re-sorted after the write.
import { describe, expect, test } from "vitest";
import {
  flatSlotAt,
  flatSlotEq,
  flatSlotOf,
  moveInOrder,
  nudgeOrder,
  withOrder,
} from "../../src/lib/layout/listOrder";

const rows = [
  { id: 1, top: 0, bottom: 32 },
  { id: 2, top: 32, bottom: 64 },
  { id: 3, top: 64, bottom: 96 },
];

describe("the drop place", () => {
  test("is before the first other row whose middle is below the pointer, else the end", () => {
    expect(flatSlotAt(rows, 3, 10)).toEqual({ beforeId: 1 });
    expect(flatSlotAt(rows, 3, 40)).toEqual({ beforeId: 2 });
    expect(flatSlotAt(rows, 1, 100)).toEqual({ beforeId: null });
  });

  test("skips the row being moved", () => {
    expect(flatSlotAt(rows, 2, 40)).toEqual({ beforeId: 3 });
  });

  test("where the mover sits now, and slot equality", () => {
    expect(flatSlotOf([1, 2, 3], 2)).toEqual({ beforeId: 3 });
    expect(flatSlotOf([1, 2, 3], 3)).toEqual({ beforeId: null });
    expect(flatSlotEq({ beforeId: 3 }, flatSlotOf([1, 2, 3], 2))).toBe(true);
    expect(flatSlotEq({ beforeId: null }, { beforeId: 1 })).toBe(false);
  });
});

describe("a move", () => {
  test("puts the mover before a row, or last", () => {
    expect(moveInOrder([1, 2, 3], 3, 1)).toEqual([3, 1, 2]);
    expect(moveInOrder([1, 2, 3], 1, null)).toEqual([2, 3, 1]);
    expect(moveInOrder([1, 2, 3], 2, 3)).toEqual([1, 2, 3]);
  });

  test("an arrow key moves one place; at an edge, nothing", () => {
    expect(nudgeOrder([1, 2, 3], 2, -1)).toEqual([2, 1, 3]);
    expect(nudgeOrder([1, 2, 3], 2, 1)).toEqual([1, 3, 2]);
    expect(nudgeOrder([1, 2, 3], 1, -1)).toBeNull();
    expect(nudgeOrder([1, 2, 3], 3, 1)).toBeNull();
    expect(nudgeOrder([1, 2, 3], 9, 1)).toBeNull();
  });
});

describe("after the write", () => {
  test("rows in the order take their place and the stamp, sorted by it", () => {
    const before = [
      { id: 1, sort_order: 1, updated_at: "a" },
      { id: 2, sort_order: 2, updated_at: "a" },
      { id: 3, sort_order: null, updated_at: "a" },
    ];
    expect(withOrder(before, [3, 1, 2], "s")).toEqual([
      { id: 3, sort_order: 1, updated_at: "s" },
      { id: 1, sort_order: 2, updated_at: "s" },
      { id: 2, sort_order: 3, updated_at: "s" },
    ]);
  });

  test("rows without a place sort by id", () => {
    const before = [
      { id: 3, sort_order: null, updated_at: "a" },
      { id: 1, sort_order: null, updated_at: "a" },
    ];
    expect(withOrder(before, [], "s").map((r) => r.id)).toEqual([1, 3]);
  });

  test("rows outside the order keep theirs", () => {
    const before = [
      { id: 1, sort_order: 5, updated_at: "a" },
      { id: 2, sort_order: 1, updated_at: "a" },
    ];
    expect(withOrder(before, [2], "s")).toEqual([
      { id: 2, sort_order: 1, updated_at: "s" },
      { id: 1, sort_order: 5, updated_at: "a" },
    ]);
  });
});

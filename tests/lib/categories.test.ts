// Characterization: pins today's behaviour (V3.3 T31).
import { describe, expect, test } from "vitest";
import type { Category } from "../../src/lib/models/types";
import {
  buildCategoryTree,
  canAttachAsChild,
  depthFromRoot,
  descendantIds,
  flattenTree,
  isDescendant,
} from "../../src/lib/categories/nest";
import {
  applyMoveInMemory,
  currentSlot,
  listLegalSlots,
  nudgeSlot,
  pickLegalSlot,
  pickSlotFromDrag,
  snapToLegalSlot,
} from "../../src/lib/categories/drag";

const cat = (id: number, name: string, parent_id: number | null, sort_order: number): Category => ({
  id,
  uuid: `c${id}`,
  name,
  colour: null,
  parent_id,
  sort_order,
  updated_at: "",
  deleted_at: null,
});

// Work > Dev > Rust (grandchild), Work > Meetings, Home, Leisure
const cats: Category[] = [
  cat(1, "Work", null, 1),
  cat(2, "Dev", 1, 1),
  cat(3, "Rust", 2, 1),
  cat(4, "Meetings", 1, 2),
  cat(5, "Home", null, 2),
  cat(6, "Leisure", null, 3),
];

describe("nest rules (grandchild max)", () => {
  test("depth and descendants", () => {
    expect([1, 2, 3, 5].map((id) => depthFromRoot(cats, id))).toEqual([0, 1, 2, 0]);
    expect(isDescendant(cats, 1, 3)).toBe(true);
    expect(isDescendant(cats, 3, 1)).toBe(false);
    expect(descendantIds(cats, 1)).toEqual([2, 3, 4]);
  });

  test("a broken parent loop stops the walk", () => {
    const loop = [cat(1, "A", 2, 1), cat(2, "B", 1, 1)];
    expect(depthFromRoot(loop, 1)).toBe(2);
    expect(isDescendant(loop, 3, 1)).toBe(false);
  });

  test("attach: no self, no cycle, no fourth tier", () => {
    expect(canAttachAsChild(cats, 5, 2)).toBe(true); // Home → under Dev = grandchild
    expect(canAttachAsChild(cats, 5, 3)).toBe(false); // under Rust = fourth tier
    expect(canAttachAsChild(cats, 2, 5)).toBe(true); // Dev (with Rust) under Home → Home>Dev>Rust, still 3 tiers
    expect(canAttachAsChild(cats, 2, 4)).toBe(false); // Dev (with Rust) under Meetings → 4 tiers
    expect(canAttachAsChild(cats, 1, 2)).toBe(false); // cycle
    expect(canAttachAsChild(cats, 1, 1)).toBe(false); // self
  });

  test("tree build and flatten keep sibling order", () => {
    expect(flattenTree(buildCategoryTree(cats)).map((r) => `${"-".repeat(r.depth)}${r.category.name}`)).toEqual([
      "Work",
      "-Dev",
      "--Rust",
      "-Meetings",
      "Home",
      "Leisure",
    ]);
  });
});

describe("drag slots", () => {
  test("current slot = parent + next sibling", () => {
    expect(currentSlot(cats, 2)).toEqual({ parentId: 1, beforeId: 4 });
    expect(currentSlot(cats, 6)).toEqual({ parentId: null, beforeId: null });
  });

  test("in-memory move renumbers the new siblings", () => {
    const moved = applyMoveInMemory(cats, 6, null, 1);
    expect(flattenTree(buildCategoryTree(moved)).filter((r) => r.depth === 0).map((r) => r.category.name)).toEqual([
      "Leisure",
      "Work",
      "Home",
    ]);
    expect(applyMoveInMemory(cats, 5, 3, null)).toBe(cats); // illegal → unchanged
  });

  test("legal slots for moving Home", () => {
    expect(listLegalSlots(cats, 5)).toMatchSnapshot();
  });

  test("pickLegalSlot / snapToLegalSlot over a depth × index grid", () => {
    const grid: unknown[] = [];
    for (const mover of [2, 5, 6])
      for (let depth = 0; depth <= 3; depth++)
        for (let index = 0; index <= 6; index++)
          grid.push({ mover, depth, index, slot: pickLegalSlot(cats, mover, depth, index) });
    expect(grid).toMatchSnapshot();
    expect(snapToLegalSlot(cats, 5, { parentId: 3, beforeId: null })).toMatchSnapshot();
  });
});

// V3.4 T55 Q7: height picks the gap, sideways travel picks the level (16px a level).
describe("pickSlotFromDrag", () => {
  /** 32px rows, top to bottom, for these ids. */
  const bands = (ids: number[]) => ids.map((id, i) => ({ id, top: i * 32, bottom: i * 32 + 32 }));
  const drag = (c: Category[], moverId: number, ids: number[], y: number, dx = 0) =>
    pickSlotFromDrag({ cats: c, moverId, rows: bands(ids), y, dx, indentPx: 16 });

  // L1 Work, L1 TTR, L1 People (the developer's example).
  const flat = [cat(10, "Work", null, 1), cat(11, "TTR", null, 2), cat(12, "People", null, 3)];

  test("a straight drag up keeps the level; right nests under the row above", () => {
    // People's row previewed below TTR; the pointer between Work and TTR.
    expect(drag(flat, 12, [10, 11, 12], 40)).toEqual({ parentId: null, beforeId: 11 });
    expect(drag(flat, 12, [10, 11, 12], 40, 16)).toEqual({ parentId: 10, beforeId: null });
    expect(drag(flat, 12, [10, 11, 12], 40, 15)).toEqual({ parentId: null, beforeId: 11 });
    expect(drag(flat, 12, [10, 11, 12], 40, 64)).toEqual({ parentId: 10, beforeId: null });
  });

  test("left moves a tag out of its parent", () => {
    // L1 Work, L2 People, L1 TTR.
    const nested = [cat(10, "Work", null, 1), cat(12, "People", 10, 1), cat(11, "TTR", null, 2)];
    expect(drag(nested, 12, [10, 12, 11], 48)).toEqual({ parentId: 10, beforeId: null });
    expect(drag(nested, 12, [10, 12, 11], 48, -16)).toEqual({ parentId: null, beforeId: 11 });
  });

  test("the row below sets the shallowest level; the row above one deeper than itself", () => {
    // Leisure between Dev and Rust: only Dev's first child fits.
    expect(drag(cats, 6, [1, 2, 3, 4, 5, 6], 60, -64)).toEqual({ parentId: 2, beforeId: 3 });
    // Between Rust and Meetings: Dev's last child, or Work's child before Meetings.
    expect(drag(cats, 6, [1, 2, 3, 4, 5, 6], 92, 32)).toEqual({ parentId: 2, beforeId: null });
    expect(drag(cats, 6, [1, 2, 3, 4, 5, 6], 92, 16)).toEqual({ parentId: 1, beforeId: 4 });
    expect(drag(cats, 6, [1, 2, 3, 4, 5, 6], 92, 0)).toEqual({ parentId: 1, beforeId: 4 });
  });

  test("never past three tiers: shallower until the parent can take it", () => {
    // Dev (with Rust) under Meetings would be a fourth tier, so it stays after Meetings.
    expect(drag(cats, 2, [1, 4, 2, 5, 6], 80, 16)).toEqual({ parentId: 1, beforeId: null });
  });

  test("an empty list drops at the top level's end", () => {
    expect(drag(cats, 5, [], 40)).toEqual({ parentId: null, beforeId: null });
  });

  test("unsorted tags fall back to id order; an unknown tag sits at the top level's end", () => {
    const loose = [cat(1, "A", null, 0), cat(2, "B", null, 0), cat(3, "C", null, 0)].map((c) => ({ ...c, sort_order: null }));
    expect(nudgeSlot(loose, 2, -1)).toEqual({ parentId: null, beforeId: 1 });
    expect(applyMoveInMemory(loose, 3, null, 1).map((c) => [c.id, c.sort_order])).toEqual([[1, 2], [2, 3], [3, 1]]);
    expect(currentSlot(cats, 99)).toEqual({ parentId: null, beforeId: null });
  });

  test("the mover's own children are skipped; the ends go to the top level", () => {
    expect(drag(cats, 2, [1, 4, 2, 3, 5, 6], 80, 16)).toEqual({ parentId: 1, beforeId: null });
    expect(drag(cats, 5, [1, 2, 3, 4, 5, 6], -10)).toEqual({ parentId: null, beforeId: 1 });
    expect(drag(cats, 5, [1, 2, 3, 4, 6, 5], 500, -64)).toEqual({ parentId: null, beforeId: null });
  });
});

describe("arrow keys on a tag's grip (V3.4 T55)", () => {
  const cats = [
    { id: 1, name: "A", colour: null, parent_id: null, sort_order: 1 },
    { id: 2, name: "B", colour: null, parent_id: null, sort_order: 2 },
    { id: 3, name: "C", colour: null, parent_id: null, sort_order: 3 },
    { id: 4, name: "A1", colour: null, parent_id: 1, sort_order: 1 },
  ] as unknown as Parameters<typeof nudgeSlot>[0];

  test("move one place among siblings", () => {
    expect(nudgeSlot(cats, 2, -1)).toEqual({ parentId: null, beforeId: 1 });
    expect(nudgeSlot(cats, 2, 1)).toEqual({ parentId: null, beforeId: null });
    expect(nudgeSlot(cats, 1, 1)).toEqual({ parentId: null, beforeId: 3 });
  });

  test("stop at the ends, stay under the same parent, and ignore unknown tags", () => {
    expect(nudgeSlot(cats, 1, -1)).toBeNull();
    expect(nudgeSlot(cats, 3, 1)).toBeNull();
    expect(nudgeSlot(cats, 4, 1)).toBeNull();
    expect(nudgeSlot(cats, 9, 1)).toBeNull();
  });
});

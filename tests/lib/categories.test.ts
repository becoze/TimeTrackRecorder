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
  pickLegalSlot,
  pickSlotFromPointer,
  snapToLegalSlot,
  type RowBox,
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

describe("pickSlotFromPointer", () => {
  // One 24px row per flattened category, 16px indent per depth, tree 0..300 wide.
  const flat = flattenTree(buildCategoryTree(cats));
  const rows: RowBox[] = flat.map((r, i) => ({
    id: r.category.id,
    depth: r.depth,
    left: r.depth * 16,
    top: i * 24,
    right: 300,
    bottom: i * 24 + 24,
  }));
  const base = {
    cats,
    rows,
    expanded: () => true,
    indentPx: 16,
    rowH: 24,
    tree: { left: 0, top: 0, right: 300, bottom: rows.length * 24 },
    zone: "tree" as const,
  };
  const last = { parentId: null, beforeId: null };

  test("chrome / outside keep the last slot", () => {
    expect(pickSlotFromPointer({ ...base, moverId: 6, x: 10, y: 10, zone: "chrome" }, { parentId: 1, beforeId: 4 })).toEqual({
      parentId: 1,
      beforeId: 4,
    });
  });

  test("pointer grid for moving Leisure and Dev", () => {
    const out: string[] = [];
    for (const moverId of [6, 2])
      for (let y = 2; y < rows.length * 24 + 24; y += 6)
        for (const x of [4, 20, 40, 150]) {
          const s = pickSlotFromPointer({ ...base, moverId, x, y }, last);
          out.push(`m${moverId} x${x} y${y} → ${s.parentId}/${s.beforeId}`);
        }
    expect(out).toMatchSnapshot();
  });
});

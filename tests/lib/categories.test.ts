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
  type PointerSlotInput,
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

  // V3.3 T43 Step 0: the branches the grid above doesn't reach, pinned before the refactor.
  test("T43 gap cases", () => {
    const pick = (name: string, over: Partial<PointerSlotInput> & { moverId: number; x: number; y: number }) => {
      const s = pickSlotFromPointer({ ...base, ...over }, last);
      return `${name} → ${s.parentId}/${s.beforeId}`;
    };
    // Work collapsed: its children have no rows.
    const collapsedRows = rows.filter((r) => ![2, 3, 4].includes(r.id)).map((r, i) => ({ ...r, top: i * 24, bottom: i * 24 + 24 }));
    // 10px gap after every row.
    const gappedRows = rows.map((r, i) => ({ ...r, top: i * 34, bottom: i * 34 + 24 }));
    // Home and Dev drawn on the same box (mid-animation overlap).
    const overlapRows = rows.map((r) => (r.id === 5 ? { ...rows.find((q) => q.id === 2)!, id: 5, depth: 0 } : r));
    // The tree starts 50px down.
    const loweredRows = rows.map((r) => ({ ...r, top: r.top + 50, bottom: r.bottom + 50 }));
    const soloCats = [cat(1, "Work", null, 1), cat(2, "Dev", 1, 1)];
    const soloRows: RowBox[] = [
      { id: 1, depth: 0, left: 0, top: 0, right: 300, bottom: 24 },
      { id: 2, depth: 1, left: 16, top: 24, right: 300, bottom: 48 },
    ];
    expect([
      pick("collapsed Work, pointer under Work", { moverId: 6, x: 40, y: 30, rows: collapsedRows, expanded: (id) => id !== 1 }),
      pick("last root has no row box, pointer below the list", { moverId: 2, x: 150, y: 500, rows: rows.filter((r) => r.id !== 6) }),
      pick("gap between Dev's block and Meetings", { moverId: 6, x: 150, y: 3 * 34 + 28, rows: gappedRows }),
      pick("two rows on one box: the deeper one wins", { moverId: 6, x: 150, y: 30, rows: overlapRows }),
      pick("only root is the mover", { moverId: 1, x: 150, y: 200, cats: soloCats, rows: soloRows }),
      pick("pointer above the first root", { moverId: 6, x: 150, y: 10, rows: loweredRows }),
    ]).toMatchSnapshot();
  });

  test("T43 gap case: the gap between two siblings that can't take the mover", () => {
    // Work's subtree is 3 deep, so it can't nest anywhere; Home (row 4) ends at 160, Leisure starts at 170.
    const gappedRows = rows.map((r, i) => ({ ...r, top: i * 34, bottom: i * 34 + 24 }));
    expect(pickSlotFromPointer({ ...base, moverId: 1, x: 150, y: 165, rows: gappedRows }, last)).toEqual({ parentId: null, beforeId: 6 });
  });
});

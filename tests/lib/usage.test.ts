// Tag usage counts and the category-delete patch (V3.3 T37): pure functions over store rows.
import { describe, expect, test } from "vitest";
import { buildCategoryTree } from "../../src/lib/categories/nest";
import { tagUsage, withoutTags } from "../../src/lib/categories/usage";
import type { Category } from "../../src/lib/models/types";

function cat(id: number, parent_id: number | null): Category {
  return { id, uuid: `c${id}`, name: `C${id}`, colour: null, parent_id, sort_order: id, updated_at: "", deleted_at: null };
}

// 1 › 2 › 3, and 4 on its own.
const tree = buildCategoryTree([cat(1, null), cat(2, 1), cat(3, 2), cat(4, null)]);

describe("tagUsage", () => {
  test("own counts the tag; family adds descendants and counts a row once", () => {
    const rows = [
      { id: 10, category_ids: [1, 3] }, // on the parent and the grandchild: once in 1's family
      { id: 11, category_ids: [3] },
      { id: 12, category_ids: [] },
    ];
    expect(tagUsage(rows, tree)).toEqual({
      own: { 1: 1, 2: 0, 3: 2, 4: 0 },
      family: { 1: 2, 2: 2, 3: 2, 4: 0 },
    });
  });

  test("no tree yet: no counts", () => {
    expect(tagUsage([{ id: 1, category_ids: [1] }], [])).toEqual({ own: {}, family: {} });
  });
});

describe("withoutTags", () => {
  test("only rows that lost a tag change, and they get the stamp", () => {
    const rows = [
      { id: 1, category_ids: [4, 2], updated_at: "old" },
      { id: 2, category_ids: [4], updated_at: "old" },
    ];
    const out = withoutTags(rows, [2, 3], "new");
    expect(out).toEqual([
      { id: 1, category_ids: [4], updated_at: "new" },
      { id: 2, category_ids: [4], updated_at: "old" },
    ]);
    expect(out[1]).toBe(rows[1]); // untouched rows keep their identity
  });
});

// Sort's rules (V3.4 T66 Q2–Q25): units, pins, order, the leftmost free column, straightening, slots.
import { describe, expect, test } from "vitest";
import { sortColumns, type SortRow } from "../../../src/lib/timeline/sortColumns";
import type { StationSpan } from "../../../src/lib/timeline/stationMoves";

const span = (startAbs: number, endAbs: number, startCol: number, endCol = startCol, slots: [number, number] = [0, 0], turnMin: number | null = null): StationSpan => ({
  startAbs,
  endAbs,
  startCol,
  endCol,
  startSlot: slots[0],
  endSlot: slots[1],
  turnMin,
});
const row = (id: number, s: StationSpan, pinned = false): SortRow => ({ id, span: s, pinned });
/** Where each row ends up: `id: col/slot` (unmoved rows keep theirs). */
const placed = (rows: SortRow[]) => {
  const moves = new Map(sortColumns(rows).map((m) => [m.id, m.after]));
  return rows.map((r) => {
    const s = moves.get(r.id) ?? r.span;
    const cols = s.startCol === s.endCol ? String(s.startCol) : [s.startCol, s.endCol].join(">");
    return `${r.id}:${cols}/${s.startSlot}`;
  });
};

describe("sortColumns", () => {
  test("longest first into the leftmost free column; ties in the current order (Q4, Q10, Q16)", () => {
    const rows = [row(1, span(600, 660, 3)), row(2, span(540, 720, 5)), row(3, span(610, 650, 1))];
    expect(placed(rows)).toEqual(["1:1/0", "2:0/0", "3:2/0"]);
    // Equal lengths: the current order, left first.
    expect(placed([row(1, span(600, 660, 3)), row(2, span(610, 670, 1))])).toEqual(["1:1/0", "2:0/0"]);
  });

  test("every Line straightened into the centre slot; an already tidy day moves nothing (Q6, Q16)", () => {
    expect(placed([row(1, span(600, 700, 0, 2, [1, -1], 30))])).toEqual(["1:0/0"]);
    expect(sortColumns([row(1, span(600, 700, 0)), row(2, span(620, 680, 1))])).toEqual([]);
  });

  test("touching activities in different columns stay apart: never joined by a Sort (Q12, Q15)", () => {
    // A ends at 660 where B starts, in another column: B can't take A's column (that would join them).
    expect(placed([row(1, span(600, 660, 0)), row(2, span(660, 720, 4))])).toEqual(["1:0/0", "2:1/0"]);
    // Two Dots at one minute never stack.
    expect(placed([row(1, span(600, 600, 2)), row(2, span(600, 600, 3))])).toEqual(["1:0/0", "2:1/0"]);
  });

  test("a junction stays together in one column, any roles (Q15, Q2)", () => {
    // A ends where B starts, both in column 3: one unit, packed left together.
    expect(placed([row(1, span(600, 660, 3)), row(2, span(660, 720, 3))])).toEqual(["1:0/0", "2:0/0"]);
  });

  test("members that run alongside keep a column side by side, left to right; the rest in the centre (Q17, Q24)", () => {
    // A fork: two starts at A's end, in slots of column 2; and a third joined later on in the centre.
    const rows = [
      row(1, span(500, 600, 2)),
      row(2, span(600, 700, 2, 2, [-1, -1])),
      row(3, span(600, 650, 2, 2, [1, 1])),
    ];
    expect(placed(rows)).toEqual(["1:0/0", "2:0/-1", "3:0/1"]);
  });

  test("out of scope or overnight: pinned; the Sort packs around it (Q3, design record Q34b)", () => {
    const rows = [row(1, span(500, 800, 0), true), row(2, span(600, 660, 4))];
    expect(placed(rows)).toEqual(["1:0/0", "2:1/0"]);
    // A pinned turned Line holds each column only over its own part.
    const turned = [row(1, span(500, 700, 0, 2, [0, 0], 50), true), row(2, span(620, 680, 5))];
    expect(placed(turned)).toEqual(["1:0>2/0", "2:0/0"]);
  });

  test("a junction with a pinned member stays in that member's column; one that can't fit goes alone (Q14, Q25)", () => {
    // B joins the pinned A at 600 in column 3; C overlaps B in column 3 already: B stays with A.
    const rows = [row(1, span(500, 600, 3), true), row(2, span(600, 700, 6)), row(3, span(610, 690, 3))];
    const after = placed(rows.map((r) => (r.id === 2 ? row(2, span(600, 700, 3)) : r)));
    expect(after).toEqual(["1:3/0", "2:3/0", "3:0/0"]);
    // Another pinned row already holds column 3 after 600: B can't stay, and goes alone, leftmost.
    const full = [row(1, span(500, 600, 3), true), row(2, span(600, 700, 3)), row(4, span(605, 700, 3, 3, [-1, -1]), true), row(5, span(605, 700, 3, 3, [1, 1]), true), row(6, span(605, 700, 3), true)];
    expect(placed(full).slice(0, 2)).toEqual(["1:3/0", "2:0/0"]);
  });
});

// The canvas styles (V3.4 T67 Q2, Q4, Q5, Q13–Q15, Q28; CP-36): each style on the playground's eight
// days, pinned as approved (equal, row by row, to the playground's generators, 2026-12-05), and the
// shared rules checked on every result.
import { describe, expect, test } from "vitest";
import { CANVAS_STYLES, styleById, styleStepName, type StyleId } from "../../../src/lib/timeline/canvasStyles";
import { partsOf } from "../../../src/lib/timeline/lineColumns";
import type { SortRow } from "../../../src/lib/timeline/sortColumns";
import type { StationSpan } from "../../../src/lib/timeline/stationMoves";
import { DAYS, randomDays } from "./canvasDays";

/** Every row after a style: `id:startCol>endCol/startSlot,endSlot@turnMin`. */
function after(id: StyleId, rows: SortRow[]): Map<number, StationSpan> {
  const spans = new Map(rows.map((r) => [r.id, r.span]));
  for (const m of styleById(id).run(rows)) spans.set(m.id, m.after);
  return spans;
}
const fmt = (rows: SortRow[], spans: Map<number, StationSpan>) =>
  rows
    .map((r) => {
      const s = spans.get(r.id) ?? r.span;
      return `${r.id}:${s.startCol}>${s.endCol}/${s.startSlot},${s.endSlot}@${s.turnMin}`;
    })
    .join(" ");

/** As approved in the Curve styles playground (2026-12-05). */
const APPROVED: Record<StyleId, Record<string, string>> = {
  pack: {
    chain: "1:0>0/0,0@null 2:0>0/0,0@null 3:1>1/0,0@null 4:1>1/0,0@null 5:0>0/0,0@null 6:1>1/0,0@null",
    fork: "1:0>0/0,0@null 2:0>0/-1,-1@null 3:0>0/1,1@null 4:1>1/0,0@null 5:2>2/0,0@null 6:1>1/0,0@null",
    stairs: "1:4>4/0,0@null 2:0>0/0,0@null 3:3>3/0,0@null 4:1>1/0,0@null 5:2>2/0,0@null 6:0>0/0,0@null",
    gap: "1:0>0/0,0@null 2:1>1/0,0@null 3:1>1/0,0@null 4:2>2/0,0@null 5:2>2/0,0@null 6:1>1/0,0@null",
    pinned: "1:0>0/0,0@null 2:1>1/0,0@null 3:3>3/0,0@null 4:0>0/0,0@null 5:0>0/0,0@null",
    sublanes: "1:1>1/0,0@null 2:2>2/0,0@null 3:0>0/0,0@null 4:3>3/0,0@null 5:1>1/0,0@null",
    busy: "1:1>1/0,0@null 2:0>0/0,0@null 3:0>0/0,0@null 4:0>0/0,0@null 5:1>1/0,0@null 6:1>1/0,0@null 7:2>2/0,0@null 8:0>0/0,0@null 9:0>0/0,0@null 10:1>1/0,0@null 11:2>2/0,0@null 12:0>0/0,0@null",
    dots: "1:0>0/0,0@null 2:2>2/0,0@null 3:4>4/0,0@null 4:3>3/0,0@null 5:1>1/0,0@null",
  },
  dodge: {
    chain: "1:0>0/0,0@null 2:0>0/0,0@null 3:1>1/0,0@null 4:3>3/0,0@null 5:2>2/0,0@null 6:4>4/0,0@null",
    fork: "1:2>2/0,0@null 2:2>2/-1,-1@null 3:2>2/1,1@null 4:0>0/0,0@null 5:4>4/0,0@null 6:1>1/0,0@null",
    stairs: "1:4>4/0,0@null 2:1>1/0,0@null 3:3>3/0,0@null 4:0>0/0,0@null 5:2>2/0,0@null 6:5>5/0,0@null",
    gap: "1:2>2/0,0@null 2:0>0/0,0@null 3:3>3/0,0@null 4:4>4/0,0@null 5:1>1/0,0@null 6:5>5/0,0@null",
    pinned: "1:0>0/0,0@null 2:1>1/0,0@null 3:3>3/0,0@null 4:4>4/0,0@null 5:2>2/0,0@null",
    sublanes: "1:1>1/0,0@null 2:0>0/0,0@null 3:2>2/0,0@null 4:3>3/0,0@null 5:1>1/0,0@null",
    busy: "1:0>0/0,0@null 2:1>1/0,0@null 3:1>1/0,0@null 4:0>0/0,0@null 5:2>2/0,0@null 6:4>4/0,0@null 7:1>1/0,0@null 8:2>2/0,0@null 9:2>2/0,0@null 10:5>5/0,0@null 11:1>1/0,0@null 12:0>0/0,0@null",
    dots: "1:1>1/0,0@null 2:2>2/0,0@null 3:5>5/0,0@null 4:3>3/0,0@null 5:4>4/0,0@null",
  },
  metro: {
    chain: "1:0>0/0,0@null 2:0>0/0,0@null 3:1>1/0,0@null 4:1>0/0,0@null 5:2>0/0,0@null 6:1>1/0,0@null",
    fork: "1:0>0/0,0@null 2:0>0/-1,-1@null 3:0>0/1,1@null 4:1>1/0,0@null 5:2>1/0,0@null 6:1>0/0,0@null",
    stairs: "1:0>0/0,0@null 2:1>0/0,0@90 3:2>0/0,0@90 4:3>0/0,0@90 5:4>0/0,0@90 6:1>1/0,0@null",
    gap: "1:1>0/0,0@null 2:0>0/0,0@null 3:0>1/0,0@90 4:2>2/0,0@null 5:2>1/0,0@null 6:2>0/0,0@60",
    pinned: "1:0>0/0,0@null 2:1>0/0,0@null 3:3>3/0,0@null 4:0>1/0,0@15 5:0>0/0,0@null",
    sublanes: "1:0>0/0,0@null 2:1>1/0,0@null 3:2>0/0,0@null 4:3>3/0,0@null 5:1>0/0,0@null",
    busy: "1:0>0/0,0@null 2:1>0/0,0@null 3:0>0/0,0@null 4:0>0/0,0@null 5:1>1/0,0@null 6:1>1/0,0@null 7:2>1/0,0@30 8:0>0/0,0@null 9:0>0/0,0@null 10:1>0/0,0@120 11:2>2/0,0@null 12:0>0/0,0@null",
    dots: "1:0>0/0,0@null 2:1>1/0,0@null 3:4>4/0,0@null 4:2>2/0,0@null 5:3>0/0,0@60",
  },
  paying: {
    chain: "1:0>0/0,0@null 2:0>0/0,0@null 3:1>1/0,0@null 4:1>1/0,0@null 5:2>2/0,0@null 6:1>1/0,0@null",
    fork: "1:0>0/0,0@null 2:0>0/-1,-1@null 3:0>0/1,1@null 4:1>1/0,0@null 5:2>2/0,0@null 6:1>1/0,0@null",
    stairs: "1:0>0/0,0@null 2:1>1/0,0@null 3:2>2/0,0@null 4:3>3/0,0@null 5:4>4/0,0@null 6:1>1/0,0@null",
    gap: "1:1>0/0,0@null 2:0>0/0,0@null 3:0>1/0,0@90 4:2>2/0,0@null 5:2>1/0,0@null 6:2>2/0,0@null",
    pinned: "1:0>0/0,0@null 2:1>0/0,0@null 3:3>3/0,0@null 4:0>1/0,0@15 5:0>0/0,0@null",
    sublanes: "1:0>0/0,0@null 2:1>1/0,0@null 3:2>2/0,0@null 4:3>3/0,0@null 5:1>1/0,0@null",
    busy: "1:0>0/0,0@null 2:1>0/0,0@null 3:0>0/0,0@null 4:0>0/0,0@null 5:1>1/0,0@null 6:1>1/0,0@null 7:2>2/0,0@null 8:0>0/0,0@null 9:0>0/0,0@null 10:1>1/0,0@null 11:2>2/0,0@null 12:0>0/0,0@null",
    dots: "1:0>0/0,0@null 2:1>1/0,0@null 3:4>4/0,0@null 4:2>2/0,0@null 5:3>3/0,0@null",
  },
  trunks: {
    chain: "1:0>0/0,0@null 2:0>0/0,0@null 3:1>1/0,0@null 4:1>1/0,0@null 5:0>0/0,0@null 6:1>1/0,0@null",
    fork: "1:0>0/0,0@null 2:0>0/-1,-1@null 3:0>0/1,1@null 4:1>1/0,0@null 5:2>1/0,0@null 6:1>0/0,0@null",
    stairs: "1:0>0/0,0@null 2:1>1/0,0@null 3:2>2/0,0@null 4:3>3/0,0@null 5:4>4/0,0@null 6:0>0/0,0@null",
    gap: "1:0>0/0,0@null 2:1>1/0,0@null 3:1>1/0,0@null 4:2>2/0,0@null 5:2>2/0,0@null 6:1>0/0,0@60",
    pinned: "1:0>0/0,0@null 2:1>1/0,0@null 3:3>3/0,0@null 4:0>0/0,0@null 5:0>0/0,0@null",
    sublanes: "1:0>0/0,0@null 2:1>2/0,0@null 3:1>1/0,0@null 4:3>3/0,0@null 5:0>0/0,0@null",
    busy: "1:0>0/0,0@null 2:1>0/0,0@null 3:0>0/0,0@null 4:0>0/0,0@null 5:1>1/0,0@null 6:1>1/0,0@null 7:2>1/0,0@30 8:0>1/0,0@null 9:1>1/0,0@null 10:0>0/0,0@null 11:2>2/0,0@null 12:0>0/0,0@null",
    dots: "1:0>0/0,0@null 2:1>1/0,0@null 3:4>4/0,0@null 4:2>2/0,0@null 5:3>0/0,0@60",
  },
};

/** Two rows sharing a station (one minute, one column) before: still sharing it after (Q2). */
function junctionsKept(rows: SortRow[], spans: Map<number, StationSpan>): boolean {
  const stations = (s: StationSpan) => (s.endAbs - s.startAbs < 0.01 ? [[s.startAbs, s.startCol]] : [[s.startAbs, s.startCol], [s.endAbs, s.endCol]]);
  // Each shared station before → the columns its rows' stations at that minute have after: one column each.
  const after = new Map<string, Set<number>>();
  const count = new Map<string, number>();
  for (const r of rows) {
    const now = stations(spans.get(r.id) ?? r.span);
    for (const [t, c] of stations(r.span)) {
      const k = `${t}:${c}`;
      count.set(k, (count.get(k) ?? 0) + 1);
      after.set(k, (after.get(k) ?? new Set()).add(now.find(([n]) => n === t)?.[1] ?? -1));
    }
  }
  return [...after].every(([k, cols]) => (count.get(k) ?? 0) < 2 || cols.size === 1);
}

/** Parts of rows from different junctions overlapping in one column and slot. */
function overlaps(rows: SortRow[], spans: Map<number, StationSpan>): number {
  const parts = rows.flatMap((r) => partsOf(spans.get(r.id) ?? r.span).map((p) => ({ id: r.id, ...p })));
  const joined = (a: number, b: number) => {
    const ra = rows.find((r) => r.id === a)?.span;
    const rb = rows.find((r) => r.id === b)?.span;
    return !!ra && !!rb && (ra.endAbs === rb.startAbs || rb.endAbs === ra.startAbs || ra.startAbs === rb.startAbs) && (ra.endCol === rb.startCol || rb.endCol === ra.startCol || ra.startCol === rb.startCol);
  };
  let n = 0;
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      const p = parts[i];
      const q = parts[j];
      if (p.id === q.id || p.col !== q.col || p.slot !== q.slot || joined(p.id, q.id)) continue;
      if (p.start < q.end - 0.001 && q.start < p.end - 0.001) n++;
    }
  return n;
}

const overlapping = (a: StationSpan, b: StationSpan) =>
  partsOf(a).some((p) => partsOf(b).some((q) => p.col === q.col && p.slot === q.slot && p.start < q.end - 0.001 && q.start < p.end - 0.001));
const share = (a: StationSpan, b: StationSpan) =>
  [a.startAbs, a.endAbs].some((t, i) => [b.startAbs, b.endAbs].some((u, j) => t === u && [a.startCol, a.endCol][i] === [b.startCol, b.endCol][j]));

/** The first pair of rows (not both pinned) a style made overlap: they didn't before and share no station. */
function madeOverlap(rows: SortRow[], spans: Map<number, StationSpan>): string | null {
  for (const a of rows)
    for (const b of rows) {
      if (a.id >= b.id || (a.pinned && b.pinned)) continue;
      const sa = spans.get(a.id) ?? a.span;
      const sb = spans.get(b.id) ?? b.span;
      if (overlapping(sa, sb) && !share(sa, sb) && !overlapping(a.span, b.span)) return `${a.id}+${b.id}`;
    }
  return null;
}

describe("canvas styles", () => {
  test("the registry: five styles, two kinds, named as the history names them (Q13, Q22, Q28)", () => {
    expect(CANVAS_STYLES.map((s) => `${s.kind}:${s.name}`)).toEqual([
      "sort:Straight pack",
      "sort:Keep and dodge",
      "curve:Compact metro",
      "curve:Turns that pay",
      "curve:Trunks and branches",
    ]);
    expect(styleStepName("pack", 12)).toBe("Sort - Straight pack (12)");
    expect(styleStepName("metro", 5)).toBe("Curve - Compact metro (5)");
  });

  for (const style of CANVAS_STYLES) {
    describe(style.name, () => {
      for (const [day, rows] of Object.entries(DAYS)) {
        test(`${day}: as approved; no overlaps, junctions kept, pinned rows unmoved`, () => {
          const spans = after(style.id, rows);
          expect(fmt(rows, spans)).toBe(APPROVED[style.id][day]);
          expect(overlaps(rows, spans)).toBe(0);
          expect(junctionsKept(rows, spans)).toBe(true);
          for (const r of rows) if (r.pinned) expect(spans.get(r.id)).toBe(r.span);
        });
      }
    });
  }

  test("every style is stable: a second run on its own result moves nothing", () => {
    for (const style of CANVAS_STYLES) {
      for (const rows of Object.values(DAYS)) {
        const once = after(style.id, rows);
        const again = rows.map((r) => ({ ...r, span: once.get(r.id) ?? r.span }));
        expect(styleById(style.id).run(again).map((m) => m.id), `${style.name}`).toEqual([]);
      }
    }
  });

  test("Natural bends: a turn sits at the Line's middle unless its columns' window holds it elsewhere (Q14)", () => {
    // Two Lines alone: metro turns B into column 0 once A has ended; its bend stays in the middle.
    const rows: SortRow[] = [
      { id: 1, span: { startAbs: 600, endAbs: 660, startCol: 0, endCol: 0, startSlot: 0, endSlot: 0, turnMin: null }, pinned: false },
      { id: 2, span: { startAbs: 630, endAbs: 750, startCol: 3, endCol: 3, startSlot: 0, endSlot: 0, turnMin: null }, pinned: false },
    ];
    expect(after("metro", rows).get(2)).toMatchObject({ startCol: 1, endCol: 0, turnMin: null });
    // A longer A: column 0 frees at 700, past B's middle (690): the bend moves to 700.
    rows[0] = { ...rows[0], span: { ...rows[0].span, endAbs: 700 } };
    expect(after("metro", rows).get(2)).toMatchObject({ startCol: 1, endCol: 0, turnMin: 70 });
  });

  test("on 300 seeded random days: no style moves a pinned row or makes an overlap; the new styles keep every junction", () => {
    randomDays(300, 7).forEach((rows, d) => {
      for (const style of CANVAS_STYLES) {
        const spans = after(style.id, rows);
        for (const r of rows) if (r.pinned) expect(spans.get(r.id)).toBe(r.span);
        expect(madeOverlap(rows, spans), `${style.name}, day ${d}`).toBeNull();
        // Straight pack (T66) may split a junction by its own rules (Q25, more than three alongside); see MF-81.
        if (style.id !== "pack") expect(junctionsKept(rows, spans), `${style.name}, day ${d}`).toBe(true);
      }
    });
  });

  test("an unknown id falls back to the first style", () => {
    expect(styleById("nope" as StyleId).id).toBe("pack");
  });
});

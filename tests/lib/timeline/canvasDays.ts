// The eight seeded days of the Curve styles playground (V3.4 T67 Q11; TTR-Design/V3/tracks/V3.4-polish/
// scratch/demos/canvas-line/curve-styles/scenes.ts), as Sort rows: minutes from midnight, stored columns
// and slots. Each is a case the styles must handle.
import type { SortRow } from "../../../src/lib/timeline/sortColumns";

const t = (s: string) => s.split(":").map(Number).reduce((h, m) => h * 60 + m);

/** A Line (or a Dot when `end` is null) in column `col` (or `col` → `endCol`). */
function L(id: number, start: string | number, end: string | null, col: number, o: { endCol?: number; slots?: [number, number]; turnMin?: number; pinned?: boolean } = {}): SortRow {
  const a = typeof start === "number" ? start : t(start);
  const b = end == null ? a : t(end);
  return {
    id,
    span: { startAbs: a, endAbs: b, startCol: col, endCol: o.endCol ?? col, startSlot: o.slots?.[0] ?? 0, endSlot: o.slots?.[1] ?? 0, turnMin: o.turnMin ?? null },
    pinned: o.pinned ?? false,
  };
}

export const DAYS: Record<string, SortRow[]> = {
  // A junction (Run → Deep work), a neighbour touching Deep work's end in another column, a Dot; Write overlaps Review.
  chain: [L(1, "07:00", "08:00", 0), L(2, "08:00", "10:30", 0), L(3, "09:00", "09:20", 1), L(4, "10:30", "11:30", 3), L(5, "11:00", "13:30", 3), L(6, "12:30", null, 4)],
  // A fork: Build and Test start where Plan ends, side by side in slots.
  fork: [
    L(1, "08:00", "09:00", 2),
    L(2, "09:00", "12:00", 2, { slots: [-1, -1] }),
    L(3, "09:00", "10:00", 2, { slots: [1, 1] }),
    L(4, "09:30", "10:30", 0),
    L(5, "10:15", "11:00", 4),
    L(6, "11:30", "12:30", 1),
  ],
  // Five 2-hour Lines 30 minutes apart, scattered; D overlaps B.
  stairs: [L(1, "08:00", "10:00", 4), L(2, "08:30", "10:30", 1), L(3, "09:00", "11:00", 3), L(4, "09:30", "11:30", 1), L(5, "10:00", "12:00", 2), L(6, "11:00", "12:00", 5)],
  // A gap opens in column 0 at 10:00; Short overlaps Mid.
  gap: [L(1, "08:00", "16:00", 2), L(2, "08:00", "10:00", 0), L(3, "10:30", "14:30", 3), L(4, "11:00", "12:00", 3), L(5, "13:00", "16:00", 1), L(6, "15:00", "16:30", 5)],
  // An overnight Line and a running Doing, pinned.
  pinned: [L(1, -120, "09:00", 0, { pinned: true }), L(2, "08:30", "11:00", 1), L(3, "10:00", "12:00", 3, { pinned: true }), L(4, "09:30", "10:30", 4), L(5, "11:30", "13:00", 2)],
  // Sub-lanes, a turned Line, a Dot.
  sublanes: [
    L(1, "09:00", "11:00", 1, { slots: [-1, -1] }),
    L(2, "09:30", "10:30", 1, { slots: [1, 1] }),
    L(3, "10:00", "12:00", 0, { endCol: 3, turnMin: 60 }),
    L(4, "10:00", null, 2),
    L(5, "11:30", "12:30", 1),
  ],
  // Twelve activities, two junctions, a Dot; Emails overlaps Deep.
  busy: [
    L(1, "07:00", null, 0),
    L(2, "07:00", "07:45", 1),
    L(3, "07:45", "08:15", 1),
    L(4, "08:30", "11:30", 0),
    L(5, "09:00", "09:15", 2),
    L(6, "09:30", "10:30", 4),
    L(7, "10:00", "10:45", 0),
    L(8, "12:00", "13:00", 2),
    L(9, "13:00", "15:30", 2),
    L(10, "13:30", "17:00", 5),
    L(11, "14:00", "14:30", 1),
    L(12, "17:30", "18:30", 0),
  ],
  // Three Dots at 10:00 and a Line starting then.
  dots: [L(1, "09:00", "11:00", 1), L(2, "10:00", null, 2), L(3, "10:00", null, 5), L(4, "10:00", null, 3), L(5, "10:00", "11:30", 4)],
};

/**
 * `count` random days from a fixed `seed` (a linear congruential generator, so every run sees the same
 * days): 4–13 rows from 08:00, some joined to an earlier row's end, some Dots, some turned, some pinned.
 */
export function randomDays(count: number, seed: number): SortRow[][] {
  let state = seed;
  const rnd = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const day = (): SortRow[] => {
    const rows: SortRow[] = [];
    const n = 4 + Math.floor(rnd() * 10);
    for (let id = 1; id <= n; id++) {
      const prev = rows.length > 0 && rnd() < 0.3 ? rows[Math.floor(rnd() * rows.length)] : null;
      const start = prev ? prev.span.endAbs : 480 + Math.floor(rnd() * 36) * 15;
      const end = start + (rnd() < 0.15 ? 0 : (1 + Math.floor(rnd() * 12)) * 15);
      const col = prev ? prev.span.endCol : Math.floor(rnd() * 5);
      const endCol = rnd() < 0.15 ? col + 1 : col;
      rows.push({ id, span: { startAbs: start, endAbs: end, startCol: col, endCol, startSlot: 0, endSlot: 0, turnMin: null }, pinned: rnd() < 0.12 });
    }
    return rows;
  };
  return Array.from({ length: count }, day);
}

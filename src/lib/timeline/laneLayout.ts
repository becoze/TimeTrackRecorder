interface TimedSpan {
  id: number;
  startMinutes: number;
  endMinutes: number;
  /** Saved order breaks ties for placement. It does not reserve a column. */
  preferredLane?: number;
  /** A stored column or the one carried over from the start day. */
  fixedLane?: number | null;
}

/**
 * True when intervals overlap in time such that they need side-by-side lanes.
 * Touching endpoints (`a.end == b.start`) do **not** overlap — they share a lane
 * (V2.1 junction). A zero-length dot at T overlaps a line only when
 * `start < T < end` (strict interior), so meeting a line at its start/end
 * keeps the same spine.
 */
export function spansOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  const aIsDot = Math.abs(aEnd - aStart) < 1e-6;
  const bIsDot = Math.abs(bEnd - bStart) < 1e-6;

  if (aIsDot && bIsDot) {
    return false;
  }
  if (aIsDot) {
    return bStart < aStart && aStart < bEnd;
  }
  if (bIsDot) {
    return aStart < bStart && bStart < aEnd;
  }
  return aStart < bEnd && bStart < aEnd;
}

function priority(span: TimedSpan): number {
  return span.preferredLane != null && span.preferredLane >= 0 ? span.preferredLane : Infinity;
}

/** Return columns in input order. Placed rows stay put. Only unplaced rows need sorting. */
export function assignLanes(items: TimedSpan[]): Map<number, number> {
  const columns = new Map<number, number>();
  const free: TimedSpan[] = [];
  for (const item of items) {
    const col = item.fixedLane;
    columns.set(item.id, col ?? 0);
    if (col == null || col < 0) free.push(item);
  }
  if (!free.length) return columns;

  const lanes: TimedSpan[][] = [];
  function place(item: TimedSpan, col: number) {
    while (lanes.length <= col) lanes.push([]);
    lanes[col].push(item);
    columns.set(item.id, col);
  }

  for (const item of items) {
    if (item.fixedLane != null && item.fixedLane >= 0) place(item, item.fixedLane);
  }
  const end = (s: TimedSpan) => Math.max(s.startMinutes, s.endMinutes);
  free.sort((a, b) => priority(a) - priority(b) || a.startMinutes - b.startMinutes || end(a) - end(b));
  for (const item of free) {
    const col = lanes.findIndex((lane) =>
      lane.every((other) => !spansOverlap(other.startMinutes, end(other), item.startMinutes, end(item))),
    );
    place(item, col < 0 ? lanes.length : col);
  }
  return columns;
}

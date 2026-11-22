import { parseTimeToMinutes } from "./timeMath";

export interface TimedSpan {
  id: string | number;
  start_time?: string;
  end_time?: string;
  /** Optional live preview minutes (stepless manip) — preferred over parsing strings. */
  startMinutes?: number;
  endMinutes?: number;
  /**
   * Preferred column for **placement order** among overlapping AOs only.
   * Actual column is always the **leftmost free** (never skip an empty left column).
   */
  preferredLane?: number;
  /**
   * Column already chosen on an earlier day. Placed before free packing so
   * an overnight activity keeps that column and neighbours flow around it.
   */
  fixedLane?: number;
}

export interface LaneAssignment {
  id: string | number;
  lane: number;
  laneCount: number;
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

type Span = TimedSpan & { start: number; end: number };

function leftmostFreeLane(laneSpans: Span[][], span: Span): number {
  const found = laneSpans.findIndex((placed) =>
    placed.every((p) => !spansOverlap(p.start, p.end, span.start, span.end)),
  );
  if (found !== -1) return found;
  return laneSpans.length;
}

function placeInLane(laneSpans: Span[][], lane: number, span: Span) {
  while (laneSpans.length <= lane) laneSpans.push([]);
  laneSpans[lane].push(span);
}

/**
 * Side-by-side lane packing.
 *
 * - Always assign the **leftmost free** column (no skipping empty left columns).
 * - `preferredLane` only affects **who is placed first** among overlaps
 *   (so users can swap order, e.g. pink left of orange when they overlap).
 */
export function assignLanes(items: TimedSpan[]): LaneAssignment[] {
  const spans: Span[] = items.map((item) => {
    const start =
      item.startMinutes != null
        ? item.startMinutes
        : parseTimeToMinutes(item.start_time ?? "00:00");
    const endRaw =
      item.endMinutes != null
        ? item.endMinutes
        : parseTimeToMinutes(item.end_time ?? "00:00");
    return { ...item, start, end: endRaw < start ? start : endRaw };
  });

  const ordered = [...spans].sort((a, b) => {
    const aPref =
      a.preferredLane != null && a.preferredLane >= 0
        ? a.preferredLane
        : null;
    const bPref =
      b.preferredLane != null && b.preferredLane >= 0
        ? b.preferredLane
        : null;
    if (aPref != null && bPref != null) {
      return aPref - bPref || a.start - b.start || a.end - b.end;
    }
    if (aPref != null) return -1;
    if (bPref != null) return 1;
    return a.start - b.start || a.end - b.end;
  });

  const laneSpans: Span[][] = [];
  const byId = new Map<string | number, number>();

  const pinned = ordered.filter(
    (span) => span.fixedLane != null && span.fixedLane >= 0,
  );
  const free = ordered.filter(
    (span) => span.fixedLane == null || span.fixedLane < 0,
  );
  for (const span of pinned) {
    const lane = span.fixedLane as number;
    placeInLane(laneSpans, lane, span);
    byId.set(span.id, lane);
  }
  for (const span of free) {
    const lane = leftmostFreeLane(laneSpans, span);
    placeInLane(laneSpans, lane, span);
    byId.set(span.id, lane);
  }

  const laneCount = Math.max(1, laneSpans.length);
  return spans.map((span) => ({
    id: span.id,
    lane: byId.get(span.id) ?? 0,
    laneCount,
  }));
}

/** Nearest packed column index for a content X (spine-ish). */
export function laneIndexFromContentX(
  contentX: number,
  axisWidth: number,
  blockInset: number,
  laneColW: number,
  laneGap: number,
  leftGutter = 0,
): number {
  const origin = axisWidth + blockInset + leftGutter;
  if (contentX <= origin) return 0;
  const pitch = laneColW + laneGap;
  return Math.max(0, Math.round((contentX - origin - laneColW / 2) / pitch));
}

/** Continuous spine X from content X (stepless column drag). */
export function spineXFromContentX(
  contentX: number,
  axisWidth: number,
  blockInset: number,
  spineX: number,
  cssW: number,
  leftGutter = 0,
): number {
  const minX = axisWidth + blockInset + leftGutter + spineX;
  const maxX = Math.max(minX, cssW - blockInset - 8);
  return Math.min(maxX, Math.max(minX, contentX));
}

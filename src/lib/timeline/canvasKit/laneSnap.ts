import {
  candidateLanesForSnap,
  laneIndexFromContentX,
  nearestLane,
  spansOverlap,
} from "../laneLayout";
import {
  AXIS_WIDTH,
  BLOCK_INSET,
  LANE0_GUTTER,
  LANE_COL_W,
  LANE_GAP,
} from "./metrics";

export type PackedSpan = {
  id: number;
  start: number;
  end: number;
  lane: number;
};

/** Stepless drop X → nearest fitting column. */
export function resolveLaneSnap(
  previewSpineX: number,
  dragged: { id: number; start: number; end: number },
  others: PackedSpan[],
): number {
  const hint = laneIndexFromContentX(
    previewSpineX,
    AXIS_WIDTH,
    BLOCK_INSET,
    LANE_COL_W,
    LANE_GAP,
    LANE0_GUTTER,
  );
  const candidates = candidateLanesForSnap(dragged, others);
  return nearestLane(candidates, hint);
}

/** Swap prefs with overlapping peers that occupy / prefer `newLane`. */
export function applyOverlapLaneSwap(opts: {
  draggedId: number;
  newLane: number;
  previousLane: number;
  spans: { id: number; start: number; end: number }[];
  prefOf: (id: number) => number | undefined;
  packedLaneOf: Map<number, number>;
  setPref: (id: number, lane: number) => void;
}): void {
  const dragged = opts.spans.find((s) => s.id === opts.draggedId);
  if (!dragged) {
    opts.setPref(opts.draggedId, opts.newLane);
    return;
  }
  for (const s of opts.spans) {
    if (s.id === opts.draggedId) continue;
    if (!spansOverlap(dragged.start, dragged.end, s.start, s.end)) continue;
    const theirPref = opts.prefOf(s.id);
    const theirLane = opts.packedLaneOf.get(s.id);
    if (theirPref === opts.newLane || theirLane === opts.newLane) {
      opts.setPref(s.id, opts.previousLane);
    }
  }
  opts.setPref(opts.draggedId, opts.newLane);
}

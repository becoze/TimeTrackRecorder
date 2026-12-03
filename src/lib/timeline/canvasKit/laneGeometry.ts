import {
  AXIS_WIDTH,
  BLOCK_INSET,
  DOT_RADIUS,
  LANE0_GUTTER,
  LANE_COL_W,
  LANE_GAP,
  RING_STROKE_W,
  SLOT_PX,
  SPINE_X,
} from "./metrics";

export function laneOriginX(lane: number): number {
  return AXIS_WIDTH + BLOCK_INSET + LANE0_GUTTER + lane * (LANE_COL_W + LANE_GAP);
}

export function laneSpineX(lane: number): number {
  return laneOriginX(lane) + SPINE_X;
}

/** A station's X: its column's centre line, and its slot left (-1) or right (1) of it (V3.4 T69). */
export function stationX(col: number, slot: number): number {
  return laneSpineX(col) + slot * SLOT_PX;
}

/**
 * Where a drag or a draw may put a station: anywhere in the canvas, a ring clear of the time axis
 * (V3.4 T65 Q92: was column 0's centre line, so its left slot was out of reach).
 */
export function clampGhostSpineX(contentX: number, cssW: number): number {
  const minX = AXIS_WIDTH + DOT_RADIUS + RING_STROKE_W / 2;
  const maxX = Math.max(minX, cssW - BLOCK_INSET - 8);
  return Math.min(maxX, Math.max(minX, contentX));
}

import { laneSpineX } from "./laneGeometry";
import { LANE_COL_W, LANE_GAP } from "./metrics";

/**
 * The column under a spine X (a drawn or dropped activity's), before any nudge to a free one: the
 * nearest main lane, so the switch sits halfway between two (V3.4 T75 Q1).
 */
export function columnAtSpineX(spineX: number): number {
  return Math.max(0, Math.round((spineX - laneSpineX(0)) / (LANE_COL_W + LANE_GAP)));
}

import { laneIndexFromContentX } from "../laneLayout";
import { AXIS_WIDTH, BLOCK_INSET, LANE0_GUTTER, LANE_COL_W, LANE_GAP } from "./metrics";

/** The column under a spine X (a drawn or dropped activity's), before any nudge to a free one. */
export function columnAtSpineX(spineX: number): number {
  return laneIndexFromContentX(spineX, AXIS_WIDTH, BLOCK_INSET, LANE_COL_W, LANE_GAP, LANE0_GUTTER);
}

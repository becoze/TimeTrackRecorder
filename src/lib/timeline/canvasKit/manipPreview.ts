import {
  laneIndexFromContentX,
  spineXFromContentX,
} from "../laneLayout";
import {
  AXIS_WIDTH,
  BLOCK_INSET,
  DOT_DRAG_PX,
  LANE0_GUTTER,
  LANE_COL_W,
  LANE_GAP,
  SPINE_X,
} from "./metrics";
import type { Clock, ManipState } from "./types";

/** The previewed range for the pointer at `curAbs`, per mode (written onto `manip`). */
function previewRange(manip: ManipState, clock: Clock, curAbs: number): void {
  switch (manip.mode) {
    case "move": {
      // Keep the duration; stop at 0 and at the end of the axis.
      const delta = curAbs - manip.pointerOriginAbs;
      const duration = manip.originEndAbs - manip.originStartAbs;
      let start = manip.originStartAbs + delta;
      let end = start + duration;
      const maxAbs = clock.maxAbs();
      if (end > maxAbs) {
        end = maxAbs;
        start = end - duration;
      }
      if (start < 0) {
        start = 0;
        end = duration;
      }
      manip.previewStartAbs = start;
      manip.previewEndAbs = end;
      return;
    }
    case "resize-start":
      manip.previewStartAbs = Math.min(curAbs, manip.originEndAbs);
      manip.previewEndAbs = manip.originEndAbs;
      return;
    case "resize-end":
      manip.previewStartAbs = manip.originStartAbs;
      manip.previewEndAbs = Math.max(curAbs, manip.originStartAbs);
      return;
    default:
      manip.previewStartAbs = curAbs;
      manip.previewEndAbs = curAbs;
  }
}

/** A move or Dot drag follows the pointer's lane; a sideways drag past the threshold marks a lane move. */
function previewLane(manip: ManipState, contentX: number, clientDx: number, cssW: number): void {
  manip.previewSpineX = spineXFromContentX(
    contentX,
    AXIS_WIDTH,
    BLOCK_INSET,
    SPINE_X,
    cssW,
    LANE0_GUTTER,
  );
  if (Math.abs(clientDx) > DOT_DRAG_PX) {
    manip.laneMoved = true;
  }
  manip.previewLane = laneIndexFromContentX(
    contentX,
    AXIS_WIDTH,
    BLOCK_INSET,
    LANE_COL_W,
    LANE_GAP,
    LANE0_GUTTER,
  );
}

export function applyManipPreview(
  manip: ManipState,
  clock: Clock,
  curAbs: number,
  contentX: number,
  clientX: number,
  originClientX: number,
  originClientY: number,
  clientY: number,
  cssW: number,
): void {
  if (
    Math.abs(clientY - originClientY) > DOT_DRAG_PX ||
    Math.abs(clientX - originClientX) > DOT_DRAG_PX
  ) {
    manip.moved = true;
  }
  previewRange(manip, clock, curAbs);
  if (manip.mode === "move" || manip.mode === "dot") {
    previewLane(manip, contentX, clientX - originClientX, cssW);
  }
}

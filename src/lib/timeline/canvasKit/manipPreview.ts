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
  const delta = curAbs - manip.pointerOriginAbs;

  if (
    Math.abs(clientY - originClientY) > DOT_DRAG_PX ||
    Math.abs(clientX - originClientX) > DOT_DRAG_PX
  ) {
    manip.moved = true;
  }

  if (manip.mode === "move") {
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
  } else if (manip.mode === "resize-start") {
    const end = manip.originEndAbs;
    let start = curAbs;
    if (start > end) start = end;
    manip.previewStartAbs = start;
    manip.previewEndAbs = end;
  } else if (manip.mode === "resize-end") {
    const start = manip.originStartAbs;
    let end = curAbs;
    if (end < start) end = start;
    manip.previewStartAbs = start;
    manip.previewEndAbs = end;
  } else {
    manip.previewStartAbs = curAbs;
    manip.previewEndAbs = curAbs;
  }

  if (manip.mode === "move" || manip.mode === "dot") {
    manip.previewSpineX = spineXFromContentX(
      contentX,
      AXIS_WIDTH,
      BLOCK_INSET,
      SPINE_X,
      cssW,
      LANE0_GUTTER,
    );
    if (Math.abs(clientX - originClientX) > DOT_DRAG_PX) {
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
}

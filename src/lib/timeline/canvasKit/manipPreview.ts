import { clampGhostSpineX } from "./laneGeometry";
import { DOT_DRAG_PX } from "./metrics";
import type { Clock, ManipState } from "./types";

/** The previewed range for the pointer at `curAbs`, per mode (written onto `manip`). */
function previewRange(manip: ManipState, clock: Clock, curAbs: number): void {
  if (manip.stationTime !== "free") {
    manip.previewStartAbs = manip.originStartAbs;
    manip.previewEndAbs = manip.originEndAbs;
    return;
  }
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
  const sideways = Math.abs(clientX - originClientX) > DOT_DRAG_PX;
  if (sideways) manip.laneMoved = true;
  if (sideways || Math.abs(clientY - originClientY) > DOT_DRAG_PX) manip.moved = true;
  previewRange(manip, clock, curAbs);
  manip.previewSpineX = clampGhostSpineX(contentX, cssW);
  manip.pointerAbs = curAbs;
  manip.pointerX = contentX;
}

export {
  AXIS_WIDTH,
  BLOCK_INSET,
  DIAMOND_R,
  DOT_DRAG_PX,
  DOT_RADIUS,
  EDGE_SCROLL_PX,
  EDGE_SCROLL_SPEED,
  HALFTONE_STEP,
  LANE0_GUTTER,
  LANE_COL_W,
  LANE_GAP,
  LINE_STROKE_W,
  RING_STROKE_W,
  ROUND_CORNER_FRAC,
  SPINE_X,
} from "./metrics";
export { snapAbsMinutes } from "./clock";
export { drawRoundedRect, truncate } from "./draw";
export { canvasFont, canvasPaper } from "./font";
export { paintStationRing } from "./paintStation";
export { paintAoBlock, type AoPaintColors, type PaintAoBlockOpts } from "./paintBlock";
export { paintJunctionBridge, paintJunctionNode } from "./paintJunction";
export { paintHandles } from "./paintHandles";
export { laneOriginX, laneSpineX, clampGhostSpineX } from "./laneGeometry";
export {
  GROUP_LANES_KEY,
  HOME_LANES_KEY,
  loadLanePrefs,
  saveLanePrefs,
  syncLanePrefsById,
} from "./lanePrefs";
export { hitTestSpans } from "./hitTest";
export { finishDrawSpan, manipModeFromZone } from "./finishSpan";
export { applyManipPreview } from "./manipPreview";
export {
  applySoftJoinSnap,
  softJoinContextFromManip,
} from "./resolveManipCommit";
export { applyOverlapLaneSwap, resolveLaneSnap } from "./laneSnap";
export type { PackedSpan } from "./laneSnap";
export type {
  Clock,
  DrawPreview,
  GestureSpan,
  HitResult,
  HitSpan,
  KitHitZone,
  ManipState,
  PersistReason,
  PointerOrigin,
  PrecisionState,
} from "./types";

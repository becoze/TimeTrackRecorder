import type { GapGhost } from "../gapGhosts";
import type { StationTime } from "../stationTraits";

export type PersistReason = "create" | "move" | "resize" | "dot";

export type KitHitZone =
  | "body"
  | "dot"
  | "endpoint-start"
  | "endpoint-end"
  | "expand-start"
  | "expand-end";

export type HitResult = {
  id: number;
  zone: KitHitZone;
};

/** A Line being drawn: the press (`startAbs`, `fromX`) and the pointer (`endAbs`, `spineX`), in drawing order. */
export type DrawPreview = {
  startAbs: number;
  endAbs: number;
  spineX: number;
  /** The press's X: the column of the station put there (V3.4 T73 Q1). */
  fromX: number;
};

export type PointerOrigin = {
  pointerId: number;
  clientX: number;
  clientY: number;
  contentX: number;
  contentY: number;
  absMinutes: number;
  hitId: number | null;
  hitZone: KitHitZone | null;
  drawing: boolean;
  precisionHold: boolean;
  manipulating: boolean;
  pendingEndClick: boolean;
  /** The gap ghost pressed (V3.4 T80), as it was then: a click creates its Line, a drag draws. */
  gap?: GapGhost;
};

export type ManipMode = "move" | "resize-start" | "resize-end" | "dot";

export type ManipState = {
  id: number;
  mode: ManipMode;
  /**
   * The dragged station's time (V3.4 T74, `stationTraits`): not free, it stays and only its column
   * moves (a plan member's, T65 Q26). Free for a body or a Dot, which move their whole row.
   */
  stationTime: StationTime;
  originStartAbs: number;
  originEndAbs: number;
  pointerOriginAbs: number;
  previewStartAbs: number;
  previewEndAbs: number;
  originLane: number;
  previewLane: number;
  previewSpineX: number | null;
  moved: boolean;
  laneMoved: boolean;
  /** Where the pointer is now: its time and content X (the column guide, V3.4 T69). */
  pointerAbs?: number;
  pointerX?: number;
};

export type PrecisionPhase =
  | "idle"
  | "holding_start"
  | "start_committed"
  | "holding_end";

export type PrecisionState = {
  phase: PrecisionPhase;
  startAbs: number | null;
  ghostAbs: number | null;
  startSpineX: number | null;
};

/** One painted segment for Line/Dot hit-test (screen space). */
export type HitSpan = {
  id: number;
  isDot: boolean;
  spineX: number;
  y0: number;
  y1: number;
  bodyTop: number;
  bodyBot: number;
  topic: string;
  /** Endpoint hit radius at the end disc (the Doing arrowhead is larger). */
  endHitR: number;
  startMinutes: number;
  endMinutes: number;
  /** A turned Line's whole path (V3.4 T62): its hit area follows it; absent = straight at spineX. */
  rail?: { x: number; y: number }[];
  /** Where a turned Line's label sits, clear of its path (B5); absent = beside `spineX`. */
  labelSpineX?: number;
};

export type Clock = {
  absAtY: (contentY: number) => number;
  snap: (abs: number) => number;
  clamp: (abs: number) => number;
  maxAbs: () => number;
};

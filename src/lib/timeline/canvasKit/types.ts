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

export type DrawPreview = {
  startAbs: number;
  endAbs: number;
  spineX: number;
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
};

export type ManipMode = "move" | "resize-start" | "resize-end" | "dot";

export type ManipState = {
  id: number;
  mode: ManipMode;
  /** Home Doing open-end: persist keeps the sentinel. Sandbox always false. */
  keepDoing: boolean;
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

export type GestureSpan = {
  id: number;
  uuid: string;
  startAbs: number;
  endAbs: number;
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
  /** Endpoint hit radius at the end disc (Doing diamond is larger). */
  endHitR: number;
  startMinutes: number;
  endMinutes: number;
};

export type Clock = {
  absAtY: (contentY: number) => number;
  snap: (abs: number) => number;
  clamp: (abs: number) => number;
  maxAbs: () => number;
};

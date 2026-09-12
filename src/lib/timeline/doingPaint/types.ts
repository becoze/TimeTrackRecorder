export type PathPoint = { x: number; y: number };

/** Sizes copied from the timeline canvas so Doing chrome matches Dot/Line. */
export type DoingMetrics = {
  dotR: number;
  diamondR: number;
  roundFrac: number;
  lineW: number;
  ringW: number;
};

export type DoingChromeSpec = {
  ctx: CanvasRenderingContext2D;
  colour: string;
  cx: number;
  y0: number;
  y1: number;
  paintStart: boolean;
  paintEnd: boolean;
  pauseArmed: boolean;
  selected: boolean;
  selectedAccent: string;
  alphaMul: number;
  metrics: DoingMetrics;
};

export type DoingChargeSpec = {
  ctx: CanvasRenderingContext2D;
  aoId: number;
  colour: string;
  cx: number;
  y0: number;
  y1: number;
  wrapStart: boolean;
  wrapEnd: boolean;
  nowMs: number;
  metrics: DoingMetrics;
  /** Doing on: schedule new sends. Off: drain in-flight only. */
  sending: boolean;
};

export type PlayHit = { x: number; y: number; r: number };

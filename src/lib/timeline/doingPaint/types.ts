export type PathPoint = { x: number; y: number };

/**
 * The Doing head where it stands: its centre, half its width and length, and how far it is turned
 * (V3.4 T79): radians, 0 pointing down, positive to the right.
 */
export type ArrowHead = { cx: number; cy: number; half: number; turn: number };

/** Sizes copied from the timeline canvas so Doing chrome matches Dot/Line. */
export type DoingMetrics = {
  dotR: number;
  /** Half the Doing end's width and length (the notched arrowhead, V3.2 T51). */
  headR: number;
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
  selected: boolean;
  selectedAccent: string;
  /** The raised head's shadow colour (V3.2 T51 U10). */
  shadowColour: string;
  alphaMul: number;
  metrics: DoingMetrics;
  /** When given, the selection marks are handed here to be drawn after the pulse (V3.2 T51 F2). */
  deferSelection?: (paint: (ctx: CanvasRenderingContext2D) => void) => void;
  /** A turned Line's whole path (V3.4 T62): the rail follows its slice from y0 to y1; absent = straight at cx. */
  rail?: PathPoint[];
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
  /** A turned Line's whole path (V3.4 T62): pulse and trucks run its slice from y0 to y1. */
  rail?: PathPoint[];
};


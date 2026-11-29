import type { GridDay } from "./axisLoadIn";

/** An activity's segment inside one band (minutes from the band's midnight). */
export interface BandSegment {
  startMinutes: number;
  endMinutes: number;
  isDot: boolean;
  /** Continues from the previous band — no start disc. */
  openTop: boolean;
  /** Continues into the next band — no end disc. */
  openBottom: boolean;
  /** Only one segment of a split activity carries the topic label. */
  labelled: boolean;
}

/** One row as the canvas shell sees it: Home activity or group member (`row`). */
export interface CanvasEntry<R> {
  id: number;
  uuid: string;
  row: R;
  /** Row colour as stored ("" = none; passes fall back to the accent). */
  colour: string;
  topic: string;
  /** Live span in absolute minutes (chronological). */
  startAbs: number;
  endAbs: number;
  seg: BandSegment;
  /** Stored station columns and bend (V3.4 T62); null = not placed yet / the middle. */
  startCol: number | null;
  endCol: number | null;
  turnMin: number | null;
  /** Each station's slot in its column (V3.4 T69). */
  startSlot: number;
  endSlot: number;
  /** Endpoint hit radius at the end disc (Home's Doing arrowhead is larger). */
  endHitR: number;
}

/**
 * One lane packing and the midnight its minutes count from (V3.3 T41). Home has one band per
 * visible day (lanes per calendar day, overnight split); Group has one band for its 7 days.
 */
export interface LaneBand<R> {
  /** Grid days painted with this band, before its bodies. */
  days: GridDay[];
  dayStartAbs: number;
  entries: CanvasEntry<R>[];
  /** A junction is painted by the band that owns its minute (never twice). */
  ownsJunction: (minutes: number) => boolean;
  /** Y for band minutes (viewport pixels when painting, content pixels when hit-testing). */
  yAt: (minutes: number) => number;
}

/**
 * The grid days in view (V3.3 T46: one rule for both canvases). Days start `offsetPx` below the
 * content top (the sandbox's spacer above Day 1; Home: 0) and there are `dayCount` of them;
 * `margin` extra days above and below; each day's `top` is in viewport pixels.
 */
export function visibleGridDays(
  top: number,
  cssH: number,
  dayH: number,
  margin: number,
  area: { offsetPx: number; dayCount: number },
): GridDay[] {
  const { offsetPx, dayCount } = area;
  const first = Math.max(0, Math.floor((top - offsetPx) / dayH) - margin);
  const last = Math.min(Math.ceil((top + cssH - offsetPx) / dayH) + margin, dayCount);
  const days: GridDay[] = [];
  for (let index = first; index < last; index++) days.push({ index, top: offsetPx + index * dayH - top });
  return days;
}

/** Where a canvas's bands come from. */
export interface BandSource<R> {
  /** Grid days from `top` (viewport tops), `margin` extra days above and below. */
  gridDays: (top: number, cssH: number, dayH: number, margin: number) => GridDay[];
  /** Bands to paint, in paint order (grid → bodies per band). */
  paintBands: (top: number, cssH: number, dayH: number) => LaneBand<R>[];
  /** Band under a content Y (null outside the workspace). */
  bandAtY: (contentY: number, dayH: number) => LaneBand<R> | null;
  /** Band whose lanes own absolute minute `abs` (lanes, commit, create settle). */
  bandAtAbs: (abs: number) => LaneBand<R>;
}

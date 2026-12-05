// A row's two stations on the canvas (V3.4 T62): where each sits, and the path between them.
// Shared by the paint passes and the shell's hit test, so both see the same Line.
import { bendCentreY, linePath, sliceY, type Pt } from "../linePath";
import type { CanvasEntry, LaneBand } from "./bands";
import { laneSpineX, stationX } from "./laneGeometry";

export interface Stations {
  /** The row's column in this band (the start's where it starts, the end's on a later day). */
  lane: number;
  startCol: number;
  endCol: number;
  /** Each station's slot in its column (V3.4 T69). */
  startSlot: number;
  endSlot: number;
  /** Each station's X as the motion core shows it now (they differ while one station is dragged). */
  startX: number;
  endX: number;
  /** A column's X as the row is shown now; `end` asks for the end station when both share a column. */
  xOf: (col: number, end?: boolean) => number;
  /** The bend as the motion core shows it, minutes after the start (V3.4 T66 Q8); absent: the row's own. */
  bendMin?: number;
}

/** A row's station columns and slots as the canvas shows them now (stored, or a sideways drop's not yet saved). */
export type ColumnsOf<R> = (en: CanvasEntry<R>) => { startCol: number | null; endCol: number | null; startSlot: number; endSlot: number };

/** Where a row's two stations are shown now (the motion core's values), or null: at their columns; `labelX` its label's slide. */
export type ShownX = { startX: number; endX: number; labelX?: number; bendMin?: number } | null;

/**
 * An entry's station columns (as shown: stored, or a drop's pending ones; a row not placed yet takes
 * the band's column) and their X as the motion core shows them (V3.4 T62 A13). A column that is
 * neither station's (a join ring in a partner's column) keeps the row's offset from its start.
 */
export function stationsOf<R>(
  en: CanvasEntry<R>,
  lane: number,
  shown: ShownX,
  columns: { startCol: number | null; endCol: number | null; startSlot: number; endSlot: number } = en,
): Stations {
  const startCol = columns.startCol ?? lane;
  const endCol = columns.endCol ?? startCol;
  const { startSlot, endSlot } = columns;
  const startX = shown?.startX ?? stationX(startCol, startSlot);
  const endX = shown?.endX ?? stationX(endCol, endSlot);
  const xOf = (col: number, end = false) => {
    if (end && col === endCol) return endX;
    if (col === startCol) return startX;
    if (col === endCol) return endX;
    return startX + laneSpineX(col) - laneSpineX(startCol);
  };
  return { lane, startCol, endCol, startSlot, endSlot, startX, endX, xOf, bendMin: shown?.bendMin };
}

/**
 * A turned Line's whole path (start station to end station) in the band's coordinates; undefined when
 * straight or a Dot. Turned by where its stations are shown, not only by their columns, so a station
 * dragged out of its column bends the Line at once and the other station stays put (V3.4 T65).
 */
export function railOf<R>(band: LaneBand<R>, en: CanvasEntry<R>, st: Stations): Pt[] | undefined {
  if (en.seg.isDot || (st.startCol === st.endCol && Math.abs(st.startX - st.endX) < 0.5)) return undefined;
  const y0 = band.yAt(en.startAbs - band.dayStartAbs);
  const y1 = band.yAt(en.endAbs - band.dayStartAbs);
  const turnY = bendCentreY(y0, y1, st.bendMin ?? en.turnMin, en.endAbs - en.startAbs);
  return linePath({ x: st.startX, y: y0 }, { x: st.endX, y: y1 }, turnY).points;
}

/** How far a Line's label (topic and time range) reaches below its top, px. */
const LABEL_BAND_PX = 40;

/**
 * The X a Line's label sits beside (V3.4 T62 B5): its spine, or for a turned Line the furthest
 * right its path runs within the label's height, so the Line never crosses its own label.
 */
export function labelSpineX(rail: Pt[] | undefined, spine: number, top: number): number {
  if (!rail) return spine;
  return Math.max(spine, ...sliceY(rail, top - 2, top + LABEL_BAND_PX).map((p) => p.x));
}

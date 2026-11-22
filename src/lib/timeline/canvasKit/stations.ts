// A row's two stations on the canvas (V3.4 T62): where each sits, and the path between them.
// Shared by the paint passes and the shell's hit test, so both see the same Line.
import { bendCentreY, linePath, sliceY, type Pt } from "../linePath";
import type { CanvasEntry, LaneBand } from "./bands";
import { laneSpineX } from "./laneGeometry";

export interface Stations {
  /** The row's column in this band (the start's where it starts, the end's on a later day). */
  lane: number;
  startCol: number;
  endCol: number;
  /** A column's X with the row's spring offset. */
  xOf: (col: number) => number;
}

/** A row's station columns as the canvas shows them now (stored, or a sideways drop's not yet saved). */
export type ColumnsOf<R> = (en: CanvasEntry<R>) => { startCol: number | null; endCol: number | null };

/**
 * An entry's station columns: as shown (`columns`: stored, or a drop's pending ones), or the band's
 * column for a row not placed yet. The row's one column spring always aims at its start column; a
 * station elsewhere keeps the spring's offset, so an overnight turned Line never pulls its spring
 * two ways in one frame. Every caller must pass the same columns, or the spring would be aimed two
 * ways (the swing after a drop, fixed 2026-11-22).
 */
export function stationsOf<R>(
  en: CanvasEntry<R>,
  lane: number,
  spineX: (id: number, lane: number) => number,
  columns: { startCol: number | null; endCol: number | null } = en,
): Stations {
  const startCol = columns.startCol ?? lane;
  const endCol = columns.endCol ?? startCol;
  const offset = spineX(en.id, startCol) - laneSpineX(startCol);
  return { lane, startCol, endCol, xOf: (col) => laneSpineX(col) + offset };
}

/** A turned Line's whole path (start station to end station) in the band's coordinates; undefined when straight or a Dot. */
export function railOf<R>(band: LaneBand<R>, en: CanvasEntry<R>, st: Stations): Pt[] | undefined {
  if (en.seg.isDot || st.startCol === st.endCol) return undefined;
  const y0 = band.yAt(en.startAbs - band.dayStartAbs);
  const y1 = band.yAt(en.endAbs - band.dayStartAbs);
  const turnY = bendCentreY(y0, y1, en.turnMin, en.endAbs - en.startAbs);
  return linePath({ x: st.xOf(st.startCol), y: y0 }, { x: st.xOf(st.endCol), y: y1 }, turnY).points;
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

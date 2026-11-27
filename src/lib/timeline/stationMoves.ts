// How a station moves on the canvas (V3.4 T65): a Line's two stations, each a time and a column, and
// the bend between them. Plain maths on one row's span, shared by Home and the sandbox; the shell
// and the stores turn the results into writes.

/** Which station of a row: a Line's start or end, or a Dot (one station). */
export type StationKey = "start" | "end" | "dot";

/** One row's position: its two stations and the bend (`turnMin` minutes after the start; null = the middle). */
export interface StationSpan {
  startAbs: number;
  endAbs: number;
  startCol: number;
  endCol: number;
  turnMin: number | null;
}

/** The station a press on `zone` selects: a ring its own, a body the end, a Dot itself (T65 Q2). */
export function stationOfZone(zone: string, isDot: boolean): StationKey {
  if (isDot || zone === "dot") return "dot";
  if (zone === "endpoint-start" || zone === "expand-start") return "start";
  return "end";
}

/**
 * The span after one station lands at `abs` in column `col` (T65 Q4, Q6, Q7). A Line that turns gets
 * its bend in the middle; stations in one column clear the bend; a Line already turned keeps a
 * stored bend where it was on the clock, held inside the Line.
 */
export function placeStation(before: StationSpan, station: "start" | "end", abs: number, col: number): StationSpan {
  const startAbs = station === "start" ? Math.min(abs, before.endAbs) : before.startAbs;
  const endAbs = station === "end" ? Math.max(abs, before.startAbs) : before.endAbs;
  const startCol = station === "start" ? col : before.startCol;
  const endCol = station === "end" ? col : before.endCol;
  const after = { startAbs, endAbs, startCol, endCol };
  if (startCol === endCol || before.startCol === before.endCol || before.turnMin == null) return { ...after, turnMin: null };
  const bendAbs = before.startAbs + before.turnMin;
  const turnMin = Math.min(endAbs - startAbs, Math.max(0, bendAbs - startAbs));
  return { ...after, turnMin };
}

/** Where the bend sits (absolute minutes): `turnMin` after the start, or the middle. */
export function bendAbs(span: StationSpan): number {
  const duration = span.endAbs - span.startAbs;
  if (span.turnMin == null) return span.startAbs + duration / 2;
  return span.startAbs + Math.min(duration, Math.max(0, span.turnMin));
}

/**
 * The time a station's column holds (T65 Q4): a straight Line's whole span; a turned one's start to
 * its bend, or its bend to its end. Its new column must be free over this part.
 */
export function stationPart(span: StationSpan, station: "start" | "end"): { start: number; end: number } {
  if (span.startCol === span.endCol) return { start: span.startAbs, end: span.endAbs };
  const bend = bendAbs(span);
  return station === "start" ? { start: span.startAbs, end: bend } : { start: bend, end: span.endAbs };
}

/** A drop's columns and bend as row fields (both tables name them alike); absent ones stay. */
export function stationFields(drop: { columns?: { startCol: number; endCol: number }; turnMin?: number | null }): {
  start_col?: number;
  end_col?: number;
  turn_min?: number | null;
} {
  return {
    ...(drop.columns ? { start_col: drop.columns.startCol, end_col: drop.columns.endCol } : {}),
    ...(drop.turnMin === undefined ? {} : { turn_min: drop.turnMin }),
  };
}

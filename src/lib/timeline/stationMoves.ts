// How a station moves on the canvas (V3.4 T65): a Line's two stations, each a time, a column and a
// slot in it (T69), and the bend between them. Plain maths on one row's span, shared by Home and the sandbox; the shell
// and the stores turn the results into writes.

/** Which station of a row: a Line's start or end, or a Dot (one station). */
export type StationKey = "start" | "end" | "dot";

/** Where a row's two stations sit: each one's column and its slot in it (-1 left, 0 the centre, 1 right; V3.4 T69). */
export interface StationColumns {
  startCol: number;
  endCol: number;
  startSlot: number;
  endSlot: number;
}

/** One row's position: its two stations and the bend (`turnMin` minutes after the start; null = the middle). */
export interface StationSpan extends StationColumns {
  startAbs: number;
  endAbs: number;
  turnMin: number | null;
}

/** A Line runs straight when both stations sit in one column and one slot; otherwise it turns (an S-bend). */
export function isStraight(c: StationColumns): boolean {
  return c.startCol === c.endCol && c.startSlot === c.endSlot;
}

/** The station a press on `zone` selects: a ring its own, a body the end, a Dot itself (T65 Q2). */
export function stationOfZone(zone: string, isDot: boolean): StationKey {
  if (isDot || zone === "dot") return "dot";
  if (zone === "endpoint-start" || zone === "expand-start") return "start";
  return "end";
}

/**
 * The span after one station lands at `abs` in column `col`, slot `slot` (its own slot when omitted)
 * (T65 Q4, Q6, Q7; T69 Q42). A Line that turns gets its bend in the middle; stations in one column and
 * slot clear the bend; a Line already turned keeps a stored bend where it was on the clock, held
 * inside the Line.
 */
export function placeStation(before: StationSpan, station: "start" | "end", abs: number, col: number, slot?: number): StationSpan {
  const startAbs = station === "start" ? Math.min(abs, before.endAbs) : before.startAbs;
  const endAbs = station === "end" ? Math.max(abs, before.startAbs) : before.endAbs;
  const startCol = station === "start" ? col : before.startCol;
  const endCol = station === "end" ? col : before.endCol;
  const startSlot = station === "start" ? (slot ?? before.startSlot) : before.startSlot;
  const endSlot = station === "end" ? (slot ?? before.endSlot) : before.endSlot;
  const after = { startAbs, endAbs, startCol, endCol, startSlot, endSlot };
  if (isStraight(after) || isStraight(before) || before.turnMin == null) return { ...after, turnMin: null };
  const bendAbs = before.startAbs + before.turnMin;
  const turnMin = Math.min(endAbs - startAbs, Math.max(0, bendAbs - startAbs));
  return { ...after, turnMin };
}

/** Where the bend sits (absolute minutes): `turnMin` after the start, or the middle. */
export function bendAbs(span: Pick<StationSpan, "startAbs" | "endAbs" | "turnMin">): number {
  const duration = span.endAbs - span.startAbs;
  if (span.turnMin == null) return span.startAbs + duration / 2;
  return span.startAbs + Math.min(duration, Math.max(0, span.turnMin));
}

/**
 * The time a station's place holds (T65 Q4): a straight Line's whole span; a turned one's start to
 * its bend, or its bend to its end. Its new column and slot must be free over this part.
 */
export function stationPart(span: StationSpan, station: "start" | "end"): { start: number; end: number } {
  if (isStraight(span)) return { start: span.startAbs, end: span.endAbs };
  const bend = bendAbs(span);
  return station === "start" ? { start: span.startAbs, end: bend } : { start: bend, end: span.endAbs };
}

/** A drop's columns, slots and bend as row fields (both tables name them alike); absent ones stay. */
export function stationFields(drop: { columns?: StationColumns; turnMin?: number | null }): {
  start_col?: number;
  end_col?: number;
  start_slot?: number;
  end_slot?: number;
  turn_min?: number | null;
} {
  const c = drop.columns;
  return {
    ...(c ? { start_col: c.startCol, end_col: c.endCol, start_slot: c.startSlot, end_slot: c.endSlot } : {}),
    ...(drop.turnMin === undefined ? {} : { turn_min: drop.turnMin }),
  };
}

/**
 * Rows moved together (a junction in junction mode, a Sort; V3.4 T65, T66) as each row's fields: its
 * span in the canvas's own form (`spanOf`), then its columns, slots and bend.
 */
export function heldPatches<P extends object>(moves: { id: number; after: StationSpan }[], spanOf: (id: number, after: StationSpan) => P) {
  return moves.map(({ id, after }) => ({ id, patch: { ...spanOf(id, after), ...stationFields({ columns: after, turnMin: after.turnMin }) } }));
}

/** A junction-mode step's hint, named by the station that owns it (T65 Q42, Q63). */
export function junctionHint(owner: { id: number; station: StationKey }): { verb: "junction"; ownerId: number; station: StationKey } {
  return { verb: "junction", ownerId: owner.id, station: owner.station };
}

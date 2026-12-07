// How a station moves on the canvas (V3.4 T65): a Line's two stations, each a time, a column and a
// slot in it (T69), and the bend between them. Plain maths on one row's span, shared by Home and the sandbox; the shell
// and the stores turn the results into writes; `heldWrites` is that turn, once for both (V3.4 T71).
import type { StepHint } from "../history/step";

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

/** A drop, handed over the moment it is released (V3.4 T62 A13.4), with a sideways drop's columns. */
export interface DropCommit {
  id: number;
  commitStartAbs: number;
  commitEndAbs: number;
  originStartAbs: number;
  originEndAbs: number;
  columns?: StationColumns;
  /** The activity the soft join pulled this drop onto (V3.4 T63: its step is a Join). */
  joinedTo?: number;
  /** A station drop's new bend (V3.4 T65 Q6, Q7); absent = unchanged. */
  turnMin?: number | null;
  /** A Straighten from the menus (V3.4 T66 Q18): its step is "Straighten for [AO]". */
  menuVerb?: "straighten" | "autoTurn";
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

/** A drop's columns, slots and bend as row fields: what `stationFields` gives. */
type StationPatch = ReturnType<typeof stationFields>;
/** The row a soft join pulled a drop onto, named in its Join step. */
type JoinPartner = Extract<StepHint, { verb: "join" }>["partner"];

/**
 * A canvas's held writes (V3.4 T71; one copy for Home and the sandbox): a drop, a sideways drop's
 * columns and a junction or style move, each held in its store's position session (T68). A canvas
 * gives its store's `hold` / `holdMany`, its span as its row's fields (`fields`) and its rows by id
 * (`partnerOf`, for a Join's name). A menu's Straighten or Auto turn names its step; a soft join
 * names its partner; a junction move is named by its owner unless the caller names it (a style).
 */
export function heldWrites<F extends object>(o: {
  /** A span with its station fields, or the station fields alone (a sideways drop's columns). */
  hold: (id: number, patch: (F & StationPatch) | StationPatch, hint?: StepHint | null) => void;
  holdMany: (patches: { id: number; patch: F & StationPatch }[], ownerId: number, hint?: StepHint | null) => void;
  fields: (id: number, startAbs: number, endAbs: number) => F;
  partnerOf: (id: number) => JoinPartner | undefined;
}) {
  const holdSpan = (settled: DropCommit, hint: StepHint | null) =>
    o.hold(settled.id, { ...o.fields(settled.id, settled.commitStartAbs, settled.commitEndAbs), ...stationFields(settled) }, hint);
  return {
    persistColumns: async (id: number, columns: StationColumns) => {
      o.hold(id, stationFields({ columns }));
    },
    persistGroup: (moves: { id: number; after: StationSpan }[], owner: { id: number; station: StationKey }, hint?: StepHint) => {
      o.holdMany(heldPatches(moves, (id, s) => o.fields(id, s.startAbs, s.endAbs)), owner.id, hint ?? junctionHint(owner));
    },
    persistSettle: async (settled: DropCommit) => {
      if (settled.menuVerb) {
        holdSpan(settled, { verb: settled.menuVerb });
        return;
      }
      const partner = settled.joinedTo == null ? undefined : o.partnerOf(settled.joinedTo);
      holdSpan(settled, partner ? { verb: "join", partner } : null);
    },
  };
}

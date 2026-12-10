// One station rule (V3.4 T74 Q8, Q12, Q13, Q22): a Line is two stations and a bend; every station has a
// row, a key, a time, a column and a slot, and the same traits. Its column is always free; what
// differs is its time (free, the plan's, or now) and whether it may join. Readers ask the traits
// here, never the row's kind.
import type { StationKey } from "./stationMoves";

/** What a canvas knows of a row: it is a plan member; it is a running Doing (its end is now). */
export interface RowFacts {
  inPlan: boolean;
  running: boolean;
}

/** A station's time: moved freely, the plan's (moved only with its plan), or now (moves with the clock). */
export type StationTime = "free" | "plan" | "now";

export interface StationTraits {
  time: StationTime;
  /** It may join, and be joined (the join picker, junction mode's moves). */
  join: boolean;
}

/** A station's traits (Q13): a running Doing's end is now; a plan member's station the plan's; else free. */
export function stationTraits(row: RowFacts, station: StationKey): StationTraits {
  if (row.running && station === "end") return { time: "now", join: false };
  if (row.inPlan) return { time: "plan", join: false };
  return { time: "free", join: true };
}

/** A Line's other station. */
const otherStation = (station: "start" | "end"): "start" | "end" => (station === "start" ? "end" : "start");

/**
 * Never cross a held station (Q13, Q19): how far a Line's station may move toward its other station
 * when that one's time isn't free: `margin` minutes short of it, a `now` station being at `now`.
 * Null when the other station is free, or is now with no clock.
 */
export function holdLimit(row: RowFacts, station: "start" | "end", otherAbs: number, now: number | undefined, margin: number): number | null {
  const time = stationTraits(row, otherStation(station)).time;
  if (time === "free") return null;
  const at = time === "now" ? now : otherAbs;
  if (at == null) return null;
  return station === "start" ? at - margin : at + margin;
}

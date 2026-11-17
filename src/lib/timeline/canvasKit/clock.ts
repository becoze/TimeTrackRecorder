import { FINE_SNAP_MINUTES } from "../timeMath";

/**
 * Snap absolute minutes to the create grid — no day clamp (overnight allowed).
 * Home: UTC-from-origin. Sandbox: offset_min from 0h. The canvas passes its zoom's unit (T60).
 */
export function snapAbsMinutes(
  minutes: number,
  step: number = FINE_SNAP_MINUTES,
): number {
  return Math.max(0, Math.round(minutes / step) * step);
}

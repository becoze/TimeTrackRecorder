import { SNAP_MINUTES } from "../timeMath";

/**
 * Snap absolute minutes to the create grid — no day clamp (overnight allowed).
 * Home: UTC-from-origin. Sandbox: offset_min from 0h.
 */
export function snapAbsMinutes(
  minutes: number,
  step: number = SNAP_MINUTES,
): number {
  return Math.max(0, Math.round(minutes / step) * step);
}

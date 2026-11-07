/**
 * Time picker motion (V3.4 T52 Q7, rare-ui's duration picker): the springs TimePicker runs, and
 * the CSS curves for what moves in CSS (the icon morph and the mode button's pop). Reduced motion
 * skips them all.
 */
import type { SpringConfig } from "../timeline/spring";
import { springEasing } from "./springEasing";

const spring = (stiffness: number, damping: number): SpringConfig => ({ stiffness, damping, mass: 1 });

export const timePickerSprings = {
  /** Segments part and widen (rare-ui's gap spring). */
  split: spring(200, 28),
  /** The field grows into the wheels and back (rare-ui's width spring). */
  grow: spring(250, 31),
  /** Digits lean with the parting's speed, then settle (rare-ui's sway). */
  sway: spring(200, 24),
  /** A typed number over range jolts and springs back (rare-ui's error spring). */
  shake: spring(700, 9),
} as const;

/** How far a shake jolts, px. */
export const SHAKE_PX = 6;

/** Most a digit leans, px. */
const SWAY_MAX = 3;
/** The parting speed (px/s of gap) at which the lean is full, as rare-ui maps it. */
const SWAY_FULL_SPEED = 70;
/** The gap the segments part by, px: the parting's progress (0–1) times this is the gap. */
const GAP_PX = 8;

/** The lean for the parting's speed (progress per second), clamped to ±3px. */
export function swayFor(splitVelocity: number): number {
  const lean = ((splitVelocity * GAP_PX) / SWAY_FULL_SPEED) * SWAY_MAX;
  return Math.max(-SWAY_MAX, Math.min(SWAY_MAX, lean));
}

export function timePickerMotionCssVars(): Record<string, string> {
  const icon = springEasing(spring(200, 28));
  const pop = springEasing(spring(520, 30));
  return {
    "--icon-morph-ms": `${icon.ms}ms`,
    "--icon-morph-ease": icon.easing,
    "--tp-pop-ms": `${pop.ms}ms`,
    "--tp-pop-ease": pop.easing,
    "--tp-pop-from": "0.4",
  };
}

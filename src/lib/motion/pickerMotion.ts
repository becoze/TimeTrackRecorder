/**
 * Field picker motion (V3.4 T52 Q7, rare-ui's duration picker; shared with the date picker, T53):
 * the springs the picker shell runs, and the CSS curves for what moves in CSS (the icon morph and
 * the mode button's pop). Reduced motion skips them all.
 */
import type { SpringConfig } from "../timeline/spring";
import { springEasing } from "./springEasing";

const spring = (stiffness: number, damping: number): SpringConfig => ({ stiffness, damping, mass: 1 });

export const pickerSprings = {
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

/** The date picker's own beats (T53 Q11): the picked box sliding, the month paging in. */
export function datePickerMotionCssVars(): Record<string, string> {
  const slide = springEasing(spring(250, 31));
  const page = springEasing(spring(200, 28));
  return {
    "--dp-slide-ms": `${slide.ms}ms`,
    "--dp-slide-ease": slide.easing,
    "--dp-page-ms": `${page.ms}ms`,
    "--dp-page-ease": page.easing,
  };
}

export function pickerMotionCssVars(): Record<string, string> {
  const icon = springEasing(spring(200, 28));
  const pop = springEasing(spring(520, 30));
  return {
    "--icon-morph-ms": `${icon.ms}ms`,
    "--icon-morph-ease": icon.easing,
    "--picker-pop-ms": `${pop.ms}ms`,
    "--picker-pop-ease": pop.easing,
    "--picker-pop-from": "0.4",
  };
}

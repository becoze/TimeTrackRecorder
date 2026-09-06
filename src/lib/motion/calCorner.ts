/**
 * Year-corner Cal entry motion knobs (T13).
 * Demo proportions from refs/cal-button — match intent, not pixels.
 */

import { SPRING_CARD, type SpringConfig } from "../timeline/spring";

/** Triangle settle from top-right (tilted). */
export const CAL_CORNER_TRI_SPRING: SpringConfig = {
  ...SPRING_CARD,
  stiffness: 360,
  damping: 26,
};

/** Year settle — secondary, little bounce on text. */
export const CAL_CORNER_YEAR_SPRING: SpringConfig = {
  stiffness: 420,
  damping: 28,
  mass: 1,
};

/** Circle smudge expand. */
export const CAL_CORNER_SMUDGE_SPRING: SpringConfig = {
  stiffness: 280,
  damping: 28,
  mass: 1,
};

export const calCornerMotion = {
  /** Settle start: triangle offset (px) + tilt (deg). */
  triFromX: 14,
  triFromY: -22,
  triFromRot: 10,
  /** Year slides along hypotenuse (px toward bottom-left of idle). */
  yearFromX: -10,
  yearFromY: 16,
  /** Stagger year after triangle starts (ms). */
  yearDelayMs: 70,
  /** Year fade on open (ms) before smudge. */
  yearFadeMs: 160,
  /** Open Cal when smudge radius / coverRadius reaches this. */
  smudgeOpenAt: 0.72,
  /** Extra radius past viewport corner cover. */
  smudgeOvershoot: 1.08,
  /** Smudge fade after Cal open (ms). */
  smudgeFadeMs: 220,
} as const;

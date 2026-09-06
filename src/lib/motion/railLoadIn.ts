/**
 * DayRail load-in knobs (dev-only).
 * CSS uses these on DayRail mount; canvas axis hours reuse `railSlotLoadIn` on
 * Timeline mount and every day-pick exit.
 */

export const railLoadIn = {
  /** Shell (clip region) from top. */
  shellMs: 340,
  shellTravelPx: 28,
  /** Selected day starts after shell. */
  focusDelayMs: 80,
  focusMs: 280,
  /** Neighbours: top → bottom stagger within the track. */
  neighbourStaggerMs: 32,
  neighbourMs: 260,
  neighbourTravelPx: 16,
  /** Callout after shell (Cal chrome = year-corner settle after load-in, T13). */
  chromeDelayMs: 140,
  chromeMs: 260,
  ease: "cubic-bezier(0.16, 1, 0.3, 1)",
  /** Drop load-in classes after this (shell + last stagger). */
  cleanupMs: 580,
} as const;

/** Control points for railLoadIn.ease — cubic-bezier(0.16, 1, 0.3, 1). */
const RAIL_EASE_X1 = 0.16;
const RAIL_EASE_Y1 = 1;
const RAIL_EASE_X2 = 0.3;
const RAIL_EASE_Y2 = 1;

export function railLoadInCssVars(): Record<string, string> {
  return {
    "--rail-shell-ms": `${railLoadIn.shellMs}ms`,
    "--rail-shell-travel": `${railLoadIn.shellTravelPx}px`,
    "--rail-focus-delay": `${railLoadIn.focusDelayMs}ms`,
    "--rail-focus-ms": `${railLoadIn.focusMs}ms`,
    "--rail-neighbour-stagger": `${railLoadIn.neighbourStaggerMs}ms`,
    "--rail-neighbour-ms": `${railLoadIn.neighbourMs}ms`,
    "--rail-neighbour-travel": `${railLoadIn.neighbourTravelPx}px`,
    "--rail-chrome-delay": `${railLoadIn.chromeDelayMs}ms`,
    "--rail-chrome-ms": `${railLoadIn.chromeMs}ms`,
    "--rail-ease": railLoadIn.ease,
  };
}

function cubicBezierSample(
  t: number,
  p1: number,
  p2: number,
): number {
  const u = 1 - t;
  return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
}

function cubicBezierDerivative(
  t: number,
  p1: number,
  p2: number,
): number {
  const u = 1 - t;
  return 3 * u * u * p1 + 6 * u * t * (p2 - p1) + 3 * t * t * (1 - p2);
}

/** Solve cubic-bezier x→y for rail ease (Newton + bisection). */
export function railLoadInEase(x: number): number {
  const tTarget = Math.min(1, Math.max(0, x));
  if (tTarget <= 0) return 0;
  if (tTarget >= 1) return 1;

  let t = tTarget;
  for (let i = 0; i < 8; i++) {
    const xEst = cubicBezierSample(t, RAIL_EASE_X1, RAIL_EASE_X2);
    const dx = cubicBezierDerivative(t, RAIL_EASE_X1, RAIL_EASE_X2);
    if (Math.abs(dx) < 1e-6) break;
    t -= (xEst - tTarget) / dx;
    t = Math.min(1, Math.max(0, t));
  }

  let lo = 0;
  let hi = 1;
  t = tTarget;
  for (let i = 0; i < 8; i++) {
    const xEst = cubicBezierSample(t, RAIL_EASE_X1, RAIL_EASE_X2);
    if (Math.abs(xEst - tTarget) < 1e-6) break;
    if (xEst < tTarget) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }

  return cubicBezierSample(t, RAIL_EASE_Y1, RAIL_EASE_Y2);
}

/**
 * Discrete slot load-in matching DayRail `.day-rail__slot` CSS:
 * delay = focusDelay + index * neighbourStagger; travel from above.
 */
export function railSlotLoadIn(
  index: number,
  elapsedMs: number,
): { opacity: number; dy: number } {
  const delay =
    railLoadIn.focusDelayMs +
    Math.max(0, index) * railLoadIn.neighbourStaggerMs;
  const raw = (elapsedMs - delay) / railLoadIn.neighbourMs;
  if (raw <= 0) {
    return { opacity: 0, dy: -railLoadIn.neighbourTravelPx };
  }
  if (raw >= 1) {
    return { opacity: 1, dy: 0 };
  }
  const e = railLoadInEase(raw);
  return {
    opacity: e,
    dy: (1 - e) * -railLoadIn.neighbourTravelPx,
  };
}

/** Wall-clock span so the last of `slotCount` slots finishes (+ small pad). */
export function railSlotLoadInDurationMs(slotCount: number): number {
  const n = Math.max(1, slotCount);
  return (
    railLoadIn.focusDelayMs +
    (n - 1) * railLoadIn.neighbourStaggerMs +
    railLoadIn.neighbourMs +
    40
  );
}

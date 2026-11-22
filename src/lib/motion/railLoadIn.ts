import { cubicBezier } from "./cubicBezier";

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

/** railLoadIn.ease as a function, for the canvas axis (the shared solver, V3.4 T62). */
const railLoadInEase = cubicBezier(0.16, 1, 0.3, 1);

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

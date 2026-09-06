/**
 * Home info pane: Review ↔ AO detail swap (T07).
 * Short fade + slight horizontal slide; leave ~30% faster than enter.
 */

export const infoPaneTransition = {
  enterMs: 280,
  leaveMs: 180,
  travelPx: 24,
  ease: "cubic-bezier(0.16, 1, 0.3, 1)",
  vueMode: "out-in" as const,
} as const;

export function infoPaneTransitionCssVars(): Record<string, string> {
  return {
    "--info-enter-ms": `${infoPaneTransition.enterMs}ms`,
    "--info-leave-ms": `${infoPaneTransition.leaveMs}ms`,
    "--info-travel": `${infoPaneTransition.travelPx}px`,
    "--info-ease": infoPaneTransition.ease,
  };
}

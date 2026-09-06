/**
 * T12 page/route transition knobs (dev-only — flip values to A/B polish).
 * Wired from AppShell; future routes inherit via shared RouterView Transition.
 */

/** `enter-leave` = B (default). `enter-only` = A for comparison. */
export type PageEnterMode = "enter-leave" | "enter-only";

/** Vue `<Transition mode>`; `undefined` = simultaneous crossfade. */
export type PageVueMode = "out-in" | "in-out" | undefined;

export const pageTransition = {
  /** Default B; set `enter-only` to compare A. */
  enterMode: "enter-leave" as PageEnterMode,
  /** Default out-in; set `undefined` for simultaneous. */
  vueMode: "out-in" as PageVueMode,
  /** Cold start: no appear (rail load-in still runs on Timeline mount). */
  appear: false,
  /** Enter: rise from below + fade. */
  enterMs: 280,
  enterTravelPx: 24,
  /** Leave: mostly fade; ~30% faster than enter. Ignored when enter-only. */
  leaveMs: 180,
  ease: "cubic-bezier(0.16, 1, 0.3, 1)",
} as const;

export function pageTransitionCssVars(): Record<string, string> {
  const leaveMs =
    pageTransition.enterMode === "enter-only" ? 0 : pageTransition.leaveMs;
  return {
    "--page-enter-ms": `${pageTransition.enterMs}ms`,
    "--page-leave-ms": `${leaveMs}ms`,
    "--page-enter-travel": `${pageTransition.enterTravelPx}px`,
    "--page-ease": pageTransition.ease,
  };
}

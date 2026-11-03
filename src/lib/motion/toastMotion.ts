/**
 * Toast motion (V3.2 T50 Q12, rare-ui's): the toast's own message pop, not the app's shared ease.
 * Card, as sonner 2.0.8 moves it: slides down from one card-height above and fades in; leaving, it
 * rises one card-height and fades; the rest glide. Icon, as rare-ui's toast pops it: the tile grows
 * in on a settling spring, then the glyph pops in on a springier one. ToastHost writes these out;
 * reduced motion skips them.
 */
import { springEasing } from "./springEasing";

const toastMotion = {
  cardMs: 400,
  cardEase: "ease",
  /** The tile starts this long after the card, from `tileFrom` of its size. */
  tileDelayMs: 240,
  tileFrom: 0.85,
  tileSpring: { stiffness: 320, damping: 36, mass: 1 },
  /** The glyph inside starts later, from `glyphFrom`, and overshoots a little. */
  glyphDelayMs: 320,
  glyphFrom: 0.4,
  glyphSpring: { stiffness: 520, damping: 30, mass: 1 },
} as const;

export function toastMotionCssVars(): Record<string, string> {
  const tile = springEasing(toastMotion.tileSpring);
  const glyph = springEasing(toastMotion.glyphSpring);
  return {
    "--toast-card-ms": `${toastMotion.cardMs}ms`,
    "--toast-card-ease": toastMotion.cardEase,
    "--toast-tile-delay": `${toastMotion.tileDelayMs}ms`,
    "--toast-tile-from": String(toastMotion.tileFrom),
    "--toast-tile-ms": `${tile.ms}ms`,
    "--toast-tile-ease": tile.easing,
    "--toast-glyph-delay": `${toastMotion.glyphDelayMs}ms`,
    "--toast-glyph-from": String(toastMotion.glyphFrom),
    "--toast-glyph-ms": `${glyph.ms}ms`,
    "--toast-glyph-ease": glyph.easing,
  };
}

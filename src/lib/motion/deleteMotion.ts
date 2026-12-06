/**
 * Delete button motion (V3.4 T57 Q12): rare-ui's delete button numbers as they are (its
 * `components/ui/delete-button.tsx`, read 2026-11-11), written out as CSS variables for
 * ui/DeleteButton.vue. Reduced motion makes every duration 0.
 */
import { springEasing } from "./springEasing";

/** rare-ui's EASE and EASE_LID. */
export const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
const EASE_LID = "cubic-bezier(0.34, 1.1, 0.64, 1)";

/** Durations, ms (rare-ui's WIDTH, LID, WALL, IN with its delay and stagger, OUT, TAP, SWAP, SETTLE). */
export const DELETE_MS = {
  open: 620,
  lid: 600,
  wall: 560,
  in: 440,
  inDelay: 140,
  stagger: 70,
  out: 300,
  tap: 200,
  swap: 220,
  settle: 450,
} as const;

/** How long the trash shows the deleted check, or the cancel squash, before resting (rare-ui's HOLD). */
export const DELETE_HOLD_MS = { deleted: 1400, kept: 600 } as const;

/** The lid's turn while open, degrees (T57 Update Q17; rare-ui turns -35). */
export const LID_OPEN_DEG = -30;

/**
 * A trash glyph's parts in its 16px box (ui/iconSet.ts): the lid's corners (handle and bar), the
 * hinge it turns about (the bar's lower left), and the body's top and base.
 */
export interface TrashGeometry {
  lidCorners: readonly (readonly [number, number])[];
  hinge: readonly [number, number];
  bodyTop: number;
  bodyBase: number;
}

/** Each icon set's trash (V3.4 T70 Q16: the canvas set's, T1 · Slotted). */
export const TRASH_GEOMETRY = {
  app: { lidCorners: [[6, 0], [10, 0], [2, 2], [14, 2], [2, 4], [14, 4]], hinge: [2, 4], bodyTop: 6, bodyBase: 15 },
  canvas: { lidCorners: [[6.5, 1.5], [9.5, 1.5], [3, 3], [13, 3], [3, 4.5], [13, 4.5]], hinge: [3, 4.5], bodyTop: 6.5, bodyBase: 14 },
} as const satisfies Record<string, TrashGeometry>;
export type TrashSet = keyof typeof TRASH_GEOMETRY;

/**
 * The open trash (Q17): the lid turned `deg` about its hinge, then dropped so the glyph is centred
 * in its box (its top as far from 0 as the body's base from 16); the body squashed from its base
 * so `gap` px stay between it and the hinge. Returns the drop (px) and the body's vertical scale.
 */
export function openTrash(deg: number, gap: number, g: TrashGeometry = TRASH_GEOMETRY.app): { drop: number; bodyScale: number } {
  const a = (deg * Math.PI) / 180;
  const [hx, hy] = g.hinge;
  const top = Math.min(...g.lidCorners.map(([x, y]) => hy + (x - hx) * Math.sin(a) + (y - hy) * Math.cos(a)));
  const drop = 16 - g.bodyBase - top;
  const bodyTop = hy + drop + gap;
  return { drop, bodyScale: (g.bodyBase - bodyTop) / (g.bodyBase - g.bodyTop) };
}

/** Space kept between the open lid's hinge and the body, px. */
const LID_GAP = 1.5;

export function deleteMotionCssVars(still: boolean, set: TrashSet = "app"): Record<string, string> {
  const press = springEasing({ stiffness: 520, damping: 18, mass: 0.5 });
  const g = TRASH_GEOMETRY[set];
  const pose = openTrash(LID_OPEN_DEG, LID_GAP, g);
  const ms = (n: number) => `${still ? 0 : n}ms`;
  return {
    "--del-ease": EASE,
    "--del-ease-lid": EASE_LID,
    "--del-open-ms": ms(DELETE_MS.open),
    "--del-lid-ms": ms(DELETE_MS.lid),
    "--del-wall-ms": ms(DELETE_MS.wall),
    "--del-in-ms": ms(DELETE_MS.in),
    "--del-in-delay": ms(DELETE_MS.inDelay),
    "--del-stagger": ms(DELETE_MS.stagger),
    "--del-out-ms": ms(DELETE_MS.out),
    "--del-tap-ms": ms(DELETE_MS.tap),
    "--del-swap-ms": ms(DELETE_MS.swap),
    "--del-settle-ms": ms(DELETE_MS.settle),
    "--del-press-ms": ms(press.ms),
    "--del-press-ease": press.easing,
    "--del-lid-open": `${LID_OPEN_DEG}deg`,
    "--del-lid-drop": `${pose.drop.toFixed(2)}px`,
    "--del-body-scale": pose.bodyScale.toFixed(3),
    "--del-lid-origin": `${g.hinge[0]}px ${g.hinge[1]}px`,
    "--del-body-origin": `8px ${g.bodyBase}px`,
  };
}

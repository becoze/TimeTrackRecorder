/**
 * Month spiral → day rail hand-off maths (moved out of MonthSpiralPicker in V3.3 T43).
 * Four timed steps: a short wait, the day labels slide across, then drop into the rail slots
 * while resizing, then the callout and the month label fade in. The picker writes these numbers
 * onto its flying elements.
 */

export type HandoffStep = "prep" | "anim1" | "anim2" | "anim3";

/** Demo timings — Part 3 40% faster (×0.6 of original). */
export const HANDOFF_STEP_MS: Record<HandoffStep, number> = {
  prep: 72,
  anim1: 288,
  anim2: 312,
  anim3: 240,
};

/** The callout slides in from this far right of its rail position. */
export const CALLOUT_SLIDE_PX = 36;
/** The month label rises from this far below its rail position. */
export const MONTH_RISE_PX = 14;

export function easeOutCubic(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return 1 - (1 - u) ** 3;
}

/** Eased progress (0..1) of a step `elapsed` ms after it began. */
export function stepEase(step: HandoffStep, elapsed: number): number {
  return easeOutCubic(Math.min(1, elapsed / HANDOFF_STEP_MS[step]));
}

export function stepDone(step: HandoffStep, elapsed: number): boolean {
  return elapsed >= HANDOFF_STEP_MS[step];
}

/** Where a flying day label starts and lands. */
export type FlyPath = {
  x0: number;
  y0: number;
  font0: number;
  x1: number;
  y1: number;
  font1: number;
  opacity0: number;
  opacity1: number;
};

/** anim1: slide across at the start height. */
export function slideFrame(it: FlyPath, u: number): { left: number; top: number } {
  return { left: it.x0 + (it.x1 - it.x0) * u, top: it.y0 };
}

/** anim2: drop to the rail slot while the size eases to the rail's. */
export function dropFrame(
  it: FlyPath,
  u: number,
): { left: number; top: number; fontPx: number; opacity: number } {
  return {
    left: it.x1,
    top: it.y0 + (it.y1 - it.y0) * u,
    fontPx: it.font0 + (it.font1 - it.font0) * u,
    opacity: it.opacity0,
  };
}

type Box = { left: number; top: number; width: number; height: number };

/** anim3 callout: from `x0` (right of the rail) to `x1`, at the callout's mid height `y1`. */
export function calloutPath(call: Box): { x0: number; x1: number; y1: number } {
  return { x1: call.left, y1: call.top + call.height / 2, x0: call.left + CALLOUT_SLIDE_PX };
}

/** anim3 month label: centre of the glyph (matches translate(-50%, -50%)), rising from `y0`. */
export function monthPath(mon: Box): { x1: number; y1: number; y0: number } {
  const mx = mon.left + mon.width / 2;
  const my = mon.top + mon.height / 2;
  return { x1: mx, y1: my, y0: my + MONTH_RISE_PX };
}

export function calloutFrame(
  p: { x0: number; x1: number; y1: number },
  u: number,
): { left: number; top: number; opacity: number } {
  return { left: p.x0 + (p.x1 - p.x0) * u, top: p.y1, opacity: u };
}

export function monthFrame(
  p: { x1: number; y0: number; y1: number },
  u: number,
): { left: number; top: number; opacity: number } {
  return { left: p.x1, top: p.y0 + (p.y1 - p.y0) * u, opacity: u };
}

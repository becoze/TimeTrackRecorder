// The app grid (V3.2 T25, blueprint §3): slots start on 16px lines, every visible size is whole
// 8px units, and the 8px gap between blocks is cut from a block's trailing side. Pure maths: the
// composables measure and apply. Sizes that come from the container are rounded in CSS instead
// (`round()` with `--grid`, tokens.css). The values match `--grid` / `--gap` in tokens.css.

export const GRID_PX = 16;
export const GAP_PX = 8;

/** Layout sizes carry sub-pixel noise; a size this close to a line counts as on it. */
const EPS = 1e-3;

/** Largest multiple of `step` not above `px`. */
export function snapDown(px: number, step = GRID_PX): number {
  return Math.floor(px / step + EPS) * step;
}

function snapUp(px: number, step: number): number {
  return Math.ceil(px / step - EPS) * step;
}

/**
 * Visible size of a stretched block (T25 Q5b): the smallest 16n − gap that holds `content`, so
 * the next block starts on a line. Stretching a stretched size returns it unchanged.
 */
export function stretchToSlot(content: number, grid = GRID_PX, gap = GAP_PX): number {
  return snapUp(content + gap, grid) - gap;
}

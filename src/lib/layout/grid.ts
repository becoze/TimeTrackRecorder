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

export type Box = { left: number; top: number; right: number; bottom: number };
export type Point = { x: number; y: number };

/** The line at or after `v`, for lines at `origin` + n squares (lines move with scrolled content, T25 CHK-2). */
function lineAtOrAfter(v: number, origin: number): number {
  return origin + snapUp(v - origin, GRID_PX);
}

/** The line at or before `v`, for lines at `origin` + n squares. */
export function lineAtOrBefore(v: number, origin: number): number {
  return origin + snapDown(v - origin);
}

/**
 * Where an anchored pop-up goes (T25 Q5c), in the coordinates of its inputs: its top on the first
 * line at least one gap below the anchor, its aligned side on the line at or outside the anchor's
 * side, its size whole squares (width rounded down, so a pop-up as wide as its field stays inside
 * it; height up, so the content fits). It flips above, or to the other side, only when this side
 * runs out of the frame and the other fits. `centre` (V3.4 T67 Q33) puts its middle on the line
 * nearest the anchor's middle, kept inside the frame; `fit` rounds its width up instead, so a pop-up
 * as wide as its content keeps it whole, and its height up to 8px units only, so every such pop-up
 * keeps the same few pixels under its last row, whatever its row count.
 */
export function placePopup(p: {
  anchor: Box;
  size: { width: number; height: number };
  align: "start" | "end" | "centre" | "beside";
  frame: Box;
  origin: Point;
  fit?: boolean;
}): Box {
  const { anchor, frame, origin } = p;
  const w = Math.max(GRID_PX, p.fit ? snapUp(p.size.width, GRID_PX) : snapDown(p.size.width));
  const h = snapUp(p.size.height, p.fit ? GAP_PX : GRID_PX);

  if (p.align === "beside") {
    const left = lineAtOrBefore(anchor.left - GAP_PX, origin.x) - w;
    if (left < frame.left) return placePopup({ ...p, align: "centre" });
    const top = Math.max(lineAtOrAfter(frame.top, origin.y),
      Math.min(lineAtOrAfter(anchor.top + GAP_PX, origin.y), lineAtOrBefore(frame.bottom - h, origin.y)));
    return { left, top, right: left + w, bottom: top + h };
  }

  let top = lineAtOrAfter(anchor.bottom + GAP_PX, origin.y);
  const above = lineAtOrBefore(anchor.top - GAP_PX, origin.y) - h;
  if (top + h > frame.bottom && above >= frame.top) top = above;

  if (p.align === "centre") {
    const mid = lineAtOrBefore((anchor.left + anchor.right) / 2 + GRID_PX / 2, origin.x);
    const left = Math.max(lineAtOrAfter(frame.left, origin.x), Math.min(lineAtOrBefore(frame.right - w, origin.x), mid - snapDown(w / 2)));
    return { left, top, right: left + w, bottom: top + h };
  }
  const startLeft = lineAtOrBefore(anchor.left, origin.x);
  const endLeft = lineAtOrAfter(anchor.right, origin.x) - w;
  let left = p.align === "start" ? startLeft : endLeft;
  if (p.align === "start" && left + w > frame.right && endLeft >= frame.left) left = endLeft;
  if (p.align === "end" && left < frame.left && startLeft + w <= frame.right) left = startLeft;

  return { left, top, right: left + w, bottom: top + h };
}

/** A box's size without a transform's scale (a 2D matrix's a, b, c, d; none: as it is). */
export function unscaled(size: { width: number; height: number }, m: { a: number; b: number; c: number; d: number } | null): { width: number; height: number } {
  if (!m) return { width: size.width, height: size.height };
  return { width: size.width / Math.hypot(m.a, m.b), height: size.height / Math.hypot(m.c, m.d) };
}

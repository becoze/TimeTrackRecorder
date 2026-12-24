// Elements on the app grid (V3.2 T25). `v-grid-block` stretches a block so the block after it
// starts on a 16px line (Q5b); `v-grid-anchor` puts a pop-up on the lines next to its button
// (Q5c). Lines move with scrolled content (CHK-2). The maths is lib/layout/grid.ts; these only
// measure and apply. A size written inside a ResizeObserver callback is a resize loop, so each
// re-measure is written on the next frame (CHK-6).
import type { ObjectDirective } from "vue";
import { GAP_PX, GRID_PX, lineAtOrBefore, placePopup, stretchToSlot, unscaled, type Box, type Point } from "../lib/layout/grid";

/** The nearest ancestor that scrolls: its content carries the lines. */
function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(p);
    if (/auto|scroll/.test(`${overflowX} ${overflowY}`)) return p;
  }
  return null;
}

/** Where `el`'s lines start: its scroller's content corner, else the window's. */
export function gridOrigin(el: HTMLElement): Point {
  const s = scroller(el);
  if (!s) return { x: 0, y: 0 };
  const r = s.getBoundingClientRect();
  return { x: r.left + s.clientLeft - s.scrollLeft, y: r.top + s.clientTop - s.scrollTop };
}

/** The Library panel follows the selected row, clamped to the card before rounding down to its grid. */
export function libraryPanelTop(
  body: HTMLElement | null,
  scroll: HTMLElement | null,
  rowSelector: string | null,
  panelHeight: () => number,
): number {
  const minTop = 2;
  if (!body || !scroll || rowSelector == null) return minTop;
  const card = body.getBoundingClientRect();
  const clip = scroll.getBoundingClientRect();
  const maxTop = Math.max(minTop, card.height - panelHeight());
  const row = scroll.querySelector(rowSelector)?.getBoundingClientRect();
  if (!row) return minTop;
  let top = row.top - card.top;
  if (row.bottom < clip.top) top = minTop;
  else if (row.top > clip.bottom) top = maxTop;
  top = Math.min(maxTop, Math.max(minTop, top));
  return lineAtOrBefore(card.top + top, gridOrigin(body).y) - card.top;
}

function boxOf(el: HTMLElement): Box {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/** Re-runs `apply` on the next frame whenever the element's size changes, until stopped. */
function watchSize(el: HTMLElement, apply: () => void): () => void {
  let frame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(apply);
  });
  observer.observe(el);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

type Stops = WeakMap<HTMLElement, () => void>;

/** Each directive keeps its own cleanups, so an element may carry both (T25 CHK-12). */
function stopper(stops: Stops) {
  return (el: HTMLElement) => {
    stops.get(el)?.();
    stops.delete(el);
  };
}

const blockStops: Stops = new WeakMap();
const anchorStops: Stops = new WeakMap();

/** Clear the stretch to read the content's own height, then stretch. */
function stretch(el: HTMLElement, gap: number) {
  el.style.minHeight = "";
  el.style.minHeight = `${stretchToSlot(el.getBoundingClientRect().height, GRID_PX, gap)}px`;
}

/** `v-grid-block` (or `v-grid-block="16"` when a 16px gap follows): visible height 16n − gap. */
export const vGridBlock: ObjectDirective<HTMLElement, number | undefined> = {
  mounted(el, { value }) {
    const gap = value ?? GAP_PX;
    el.dataset.grid = "block";
    stretch(el, gap);
    blockStops.set(el, watchSize(el, () => stretch(el, gap)));
  },
  unmounted: stopper(blockStops),
};

export type GridAnchor = {
  align: "start" | "end" | "centre";
  /** A teleported panel alongside a card inside a clipped scroller. */
  beside?: HTMLElement;
  /** Round the width up to whole squares: a pop-up as wide as its content (V3.4 T67 Q33). */
  fit?: boolean;
  /** Anchor at a point in the offset parent (a click), framed by that parent; else the parent's box. */
  point?: Point | null;
};

const anchors = new WeakMap<HTMLElement, GridAnchor>();

/** Where a pop-up may go before it flips: its scroller's box, else the window. */
function frameOf(el: HTMLElement): Box {
  const s = scroller(el);
  return s ? boxOf(s) : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

/**
 * A pop-up's own size, without its transform: it is placed as it mounts, while a pop motion still
 * scales it (85% at the start; V3.4 T67 Q33), and must be sized as it will rest.
 */
function unscaledSize(el: HTMLElement): { width: number; height: number } {
  const t = getComputedStyle(el).transform;
  return unscaled(el.getBoundingClientRect(), t && t !== "none" ? new DOMMatrixReadOnly(t) : null);
}

function place(el: HTMLElement) {
  const opts = anchors.get(el);
  const parent = el.offsetParent as HTMLElement | null;
  if (!opts || !parent) return;
  el.style.width = "";
  el.style.minHeight = "";
  const own = unscaledSize(el);
  const pr = boxOf(parent);
  const pt = opts.point;
  const frame = pt ? pr : frameOf(el);
  const host = opts.beside ? boxOf(opts.beside) : pr;
  const anchor = pt ? { left: pr.left + pt.x, top: pr.top + pt.y, right: pr.left + pt.x, bottom: pr.top + pt.y } : host;
  const box = placePopup({
    anchor,
    size: { width: own.width, height: own.height },
    align: opts.beside ? "beside" : opts.align,
    fit: opts.fit,
    frame,
    origin: gridOrigin(el),
  });
  // Home's menus may flip or slide sideways to keep clear of a window edge.
  const x = Math.max(0, Math.min(box.right - box.left, (anchor.left + anchor.right) / 2 - box.left));
  el.style.setProperty("--pop-origin", `${x}px ${box.top < anchor.top ? "bottom" : "top"}`);
  el.style.left = `${box.left - pr.left - parent.clientLeft}px`;
  el.style.top = `${box.top - pr.top - parent.clientTop}px`;
  el.style.width = `${box.right - box.left}px`;
  el.style.minHeight = `${box.bottom - box.top}px`;
}

/**
 * `v-grid-anchor="{ align: 'end' }"` on an absolutely placed pop-up: its offset parent is the
 * wrapper around its button (the anchor). Placed on mount, on its own resize and the window's.
 */
export const vGridAnchor: ObjectDirective<HTMLElement, GridAnchor> = {
  mounted(el, { value }) {
    anchors.set(el, value);
    el.dataset.grid = "block";
    place(el);
    const onResize = () => place(el);
    window.addEventListener("resize", onResize);
    const unwatch = watchSize(el, onResize);
    anchorStops.set(el, () => {
      unwatch();
      window.removeEventListener("resize", onResize);
    });
  },
  updated(el, { value, oldValue }) {
    anchors.set(el, value);
    if (value.beside !== oldValue?.beside || value.align !== oldValue?.align || value.fit !== oldValue?.fit || value.point?.x !== oldValue?.point?.x || value.point?.y !== oldValue?.point?.y) {
      place(el);
    }
  },
  unmounted: stopper(anchorStops),
};

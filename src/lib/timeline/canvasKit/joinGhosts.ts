// The join picker's ghost Lines (V3.4 T65 Q17, Q24, Q97, Q101, Q104, Q106; contract CP-32): a preview
// of each offered join, drawn on the canvas over the activities. A chain ghost is a Line's width in
// Grey at 30%; a same-role ghost is thinner and lighter: it draws out its whole length like a chain
// ghost, then its far part fades, leaving about 40px from the clicked station (Q108). Each draws out
// along its path by its open amount. As in the T64 playground: drawn
// under the stations (a ring covers its start); hovered, a darker stroke grows along it from the
// clicked station, the others dim 30%, both on springs; a Grey ring over the station it would join.
import type { JoinKind } from "../joinPicker";
import { stretchOf, type Pt } from "../linePath";
import { canvasPaper } from "./font";
import { DOT_RADIUS, LINE_STROKE_W, RING_STROKE_W } from "./metrics";
import { strokePath as stroke } from "./paintStops";

/** One ghost as painted, its path from the clicked station out (view px). */
export interface GhostPaint {
  pts: Pt[];
  kind: JoinKind;
  /** How far it has drawn out, 0 … 1 of its length. */
  draw: number;
  /** The hover stroke grown along it, 0 … 1 (Q104). */
  hover: number;
  /** Its strength while another is hovered: 1 … 0.7. */
  dim: number;
  /** A same-role ghost drawn out, settling to its 40px: 0 whole … 1 settled (Q108). */
  settle: number;
}

/** The look of each kind at rest (Q17, Q106), and its hover stroke's strength. */
const LOOK: Record<JoinKind, { width: number; alpha: number; hover: number }> = {
  chain: { width: LINE_STROKE_W, alpha: 0.3, hover: 0.4 },
  same: { width: 4, alpha: 0.15, hover: 0.25 },
};
/** A same-role ghost at rest: whole for this far from the clicked station, then fading to clear over `FAINT_FADE_PX`. */
const FAINT_SHOWN_PX = 40;
const FAINT_FADE_PX = 16;
const FADE_STEPS = 4;
/** Others while one is hovered (Q104). */
export const GHOST_DIM = 0.7;

export function pathLength(pts: Pt[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return len;
}

/**
 * A same-role ghost's drawn part: whole while it draws out; then, as it settles, its first 40px stay,
 * the next 16px fade in steps and the rest goes clear (Q106, Q108).
 */
function paintFaint(ctx: CanvasRenderingContext2D, pts: Pt[], drawn: number, alpha: number, settle: number) {
  stroke(ctx, stretchOf(pts, 0, Math.min(drawn, FAINT_SHOWN_PX)));
  const step = FAINT_FADE_PX / FADE_STEPS;
  for (let i = 0; i < FADE_STEPS && FAINT_SHOWN_PX + i * step < drawn; i++) {
    const from = FAINT_SHOWN_PX + i * step;
    ctx.globalAlpha = alpha * (1 - (settle * (i + 1)) / (FADE_STEPS + 1));
    stroke(ctx, stretchOf(pts, from, Math.min(drawn, from + step)));
  }
  const tail = FAINT_SHOWN_PX + FAINT_FADE_PX;
  if (settle >= 0.99 || drawn <= tail) return;
  ctx.globalAlpha = alpha * (1 - settle);
  stroke(ctx, stretchOf(pts, tail, drawn));
}

/** A ghost's Line: its drawn part (a same-role one's settling to its first 40px), then the hover stroke growing along it. */
function paintGhostLine(ctx: CanvasRenderingContext2D, g: GhostPaint, fade: number) {
  const look = LOOK[g.kind];
  const len = pathLength(g.pts);
  const drawn = len * Math.max(0, Math.min(1, g.draw));
  const alpha = look.alpha * g.dim * fade;
  ctx.lineWidth = look.width;
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  ctx.globalAlpha = alpha;
  if (g.kind === "chain") stroke(ctx, stretchOf(g.pts, 0, drawn));
  else paintFaint(ctx, g.pts, drawn, alpha, Math.max(0, Math.min(1, g.settle)));
  if (g.hover <= 0.001) return;
  ctx.globalAlpha = look.hover * fade;
  stroke(ctx, stretchOf(g.pts, 0, len * Math.min(1, g.hover)));
}

/** The ghosts' Lines, under the stations: faded together by `fade` (1 open … 0 closed). */
export function paintGhostLines(ctx: CanvasRenderingContext2D, ghosts: GhostPaint[], fade: number, grey: string) {
  if (fade <= 0 || ghosts.length === 0) return;
  ctx.save();
  ctx.strokeStyle = grey;
  for (const g of ghosts) paintGhostLine(ctx, g, fade);
  ctx.restore();
}

/** A Grey ring over each station a chain ghost would join, once drawn out (a same-role one's while hovered). */
export function paintGhostRings(ctx: CanvasRenderingContext2D, ghosts: GhostPaint[], fade: number, grey: string) {
  if (fade <= 0) return;
  const r = DOT_RADIUS - RING_STROKE_W / 2;
  ctx.save();
  ctx.strokeStyle = grey;
  ctx.lineWidth = RING_STROKE_W;
  for (const g of ghosts) {
    const shown = g.kind === "chain" ? Math.max(0, g.draw - 0.66) * 3 : g.hover;
    if (shown <= 0.01) continue;
    const end = g.pts[g.pts.length - 1];
    ctx.globalAlpha = Math.min(1, shown) * fade * g.dim;
    ctx.beginPath();
    ctx.arc(end.x, end.y, r, 0, Math.PI * 2);
    ctx.fillStyle = canvasPaper();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** The ghost a press or hover at `p` is on: within its width and a few px (its whole length, faint ones too); -1 for none. */
export function ghostAt(paths: { pts: Pt[]; kind: JoinKind }[], p: Pt, near: (pts: Pt[], p: Pt) => number): number {
  let best = -1;
  let bestD = Infinity;
  paths.forEach((g, i) => {
    const d = near(g.pts, p);
    if (d <= Math.max(8, LOOK[g.kind].width / 2 + 3) && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

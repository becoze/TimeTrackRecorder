// The gap ghosts' dots (V3.4 T80 Q8, Q16, picked in a playground): a Line that isn't there yet, as
// small Grey blocks along its path, under every Line and station. Hovered, full Grey ones grow along
// it from its start, as the join picker's ghosts do. Which ghosts there are: `gapGhosts.ts`.
import { nearestOnPath, stretchOf, xAtY, type Pt } from "../linePath";
import { pathLength } from "./joinGhosts";

/** One ghost as painted, its path from its start down (view px). */
export interface GapDots {
  pts: Pt[];
  /** The gap's first: whole at rest. A second or third shows only its ends. */
  first: boolean;
  /** Its dots start this many px before its path: one ending with an earlier ghost keeps in step with it there. */
  phase: number;
  /** An end it has in common with an earlier ghost, which draws it. */
  sharesStart: boolean;
  sharesEnd: boolean;
  /** The dark dots grown along it, 0 … 1. */
  hover: number;
  /** Its share of the look: its fade in or out, its dim while another is hovered. */
  strength: number;
}

const WIDTH = 4;
const LENGTH = 8;
const PERIOD = LENGTH + 5;
const CORNER = 1;
const REST_ALPHA = 0.45;
/** A second or third one at rest: whole for this far from each end, then fading to clear. */
const ENDS_PX = 40;
const ENDS_FADE_PX = 16;

/** How far along the path it passes `y`. */
const alongAt = (pts: Pt[], y: number) => nearestOnPath(pts, { x: xAtY(pts, y), y }).at;

/**
 * The dots from `from` to `to` px along a ghost, each lying along it; one the stretch ends in is cut
 * there. `alphaAt`: a dot's alpha, by its middle.
 */
function paintDots(ctx: CanvasRenderingContext2D, { pts, phase }: GapDots, from: number, to: number, alphaAt: (at: number) => number) {
  for (let k = Math.floor((from + phase - LENGTH) / PERIOD); k * PERIOD - phase < to; k++) {
    const a = Math.max(from, k * PERIOD - phase);
    const b = Math.min(to, k * PERIOD - phase + LENGTH);
    if (b - a < 0.05) continue;
    const piece = stretchOf(pts, a, b);
    const p = piece[0];
    const q = piece[piece.length - 1];
    ctx.save();
    ctx.globalAlpha = alphaAt((a + b) / 2);
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(q.y - p.y, q.x - p.x));
    ctx.beginPath();
    ctx.roundRect(0, -WIDTH / 2, b - a, WIDTH, Math.min(CORNER, (b - a) / 2));
    ctx.fill();
    ctx.restore();
  }
}

/** A ghost: its dots at rest, then the dark ones grown over them; only what is in view. */
function paintGhost(ctx: CanvasRenderingContext2D, g: GapDots, cssH: number) {
  const len = pathLength(g.pts);
  const top = alongAt(g.pts, -PERIOD);
  const bottom = alongAt(g.pts, cssH + PERIOD);
  const between = (from: number, to: number, alphaAt: (at: number) => number) =>
    paintDots(ctx, g, Math.max(from, top), Math.min(to, bottom), alphaAt);
  const rest = REST_ALPHA * g.strength;
  const shown = ENDS_PX + ENDS_FADE_PX;
  const end = (fromEnd: number) => rest * Math.max(0, Math.min(1, (shown - fromEnd) / ENDS_FADE_PX));
  if (g.first) between(0, len, () => rest);
  if (!g.first && !g.sharesStart) between(0, Math.min(len, shown), end);
  if (!g.first && !g.sharesEnd) between(Math.max(0, len - shown), len, (at) => end(len - at));
  if (g.hover > 0.005) between(0, len * Math.min(1, g.hover), () => g.strength);
}

/** The gap ghosts, in the order given (a hovered one last, over the others' dots). */
export function paintGapDots(ctx: CanvasRenderingContext2D, ghosts: GapDots[], cssH: number, grey: string) {
  ctx.save();
  ctx.fillStyle = grey;
  for (const g of ghosts) if (g.strength > 0.01) paintGhost(ctx, g, cssH);
  ctx.restore();
}

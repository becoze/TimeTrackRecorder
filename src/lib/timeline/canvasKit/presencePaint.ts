// A row entering or leaving the canvas (V3.4 T70 Q14, look a · Draw out / draw back, picked in the
// enter-leave playground): its start ring pops in, its Line draws out along its path to the end, whose
// ring appears as the Line arrives, and its label fades in; leaving is the same played back. Drawn from
// a look kept as the row was last painted, so a row already gone from its store can still leave.
import { stretchOf, type Pt } from "../linePath";
import { canvasPaper } from "./font";
import { pathLength } from "./joinGhosts";
import { paintLabel, type LabelPaint } from "./labelPass";
import { DOT_RADIUS, LINE_STROKE_W, RING_STROKE_W } from "./metrics";
import { strokePath } from "./paintStops";

/** One row as painted in one band: enough to draw it entering or leaving. */
export interface PresenceLook {
  id: number;
  /** Its path in viewport px (one point for a Dot). */
  pts: Pt[];
  colour: string;
  isDot: boolean;
  /** Its label as painted, if it had one. */
  label: LabelPaint | null;
  /** The scroll top it was painted at, px: a later frame shifts it by the difference. */
  top: number;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ramp = (p: number, a: number, b: number) => clamp((p - a) / (b - a));

/** How much of each part shows at progress `p` (0 gone … 1 whole): the playground's look a. */
export function presenceParts(p: number): { line: number; startRing: number; endRing: number; label: number; dot: number } {
  return { line: ramp(p, 0.1, 0.88), startRing: ramp(p, 0, 0.18), endRing: ramp(p, 0.84, 1), label: ramp(p, 0.35, 1), dot: clamp(p) };
}

/**
 * A plain station ring, scaled about its centre (none drawn when too small to see). Its Paper fill is solid,
 * so the Line's end under it never shows (V3.4 T78 Q2); `strength` is its outline's.
 */
function ring(ctx: CanvasRenderingContext2D, at: Pt, colour: string, scale: number, strength: number) {
  if (scale <= 0.01) return;
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.arc(0, 0, DOT_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = canvasPaper();
  ctx.fill();
  if (strength < 1) ctx.globalAlpha = strength;
  ctx.lineWidth = RING_STROKE_W;
  ctx.strokeStyle = colour;
  ctx.stroke();
  ctx.restore();
}

/**
 * One look at progress `p`, shifted down by `dy` px (a scroll since it was kept). `strength`: its Line's and
 * rings' outlines (a ghost, V3.4 T78 Q3); the rings' fills stay solid, so they lie whole over the Line, as a
 * real station does.
 */
export function paintPresence(ctx: CanvasRenderingContext2D, look: PresenceLook, p: number, dy = 0, strength = 1) {
  if (p <= 0.001) return;
  const parts = presenceParts(p);
  ctx.save();
  ctx.translate(0, dy);
  const pts = look.pts;
  if (look.isDot) {
    ring(ctx, pts[0], look.colour, parts.dot, strength);
  } else {
    const to = pathLength(pts) * parts.line;
    if (to > 0) {
      ctx.save();
      if (strength < 1) ctx.globalAlpha = strength;
      ctx.strokeStyle = look.colour;
      ctx.lineWidth = LINE_STROKE_W;
      ctx.lineCap = "butt";
      ctx.lineJoin = "round";
      strokePath(ctx, stretchOf(pts, 0, to));
      ctx.restore();
    }
    ring(ctx, pts[0], look.colour, parts.startRing, strength);
    ring(ctx, pts[pts.length - 1], look.colour, parts.endRing, strength);
  }
  if (look.label && parts.label > 0.01) {
    ctx.globalAlpha = parts.label; // its stacked dot
    paintLabel(ctx, { ...look.label, alpha: parts.label });
  }
  ctx.restore();
}

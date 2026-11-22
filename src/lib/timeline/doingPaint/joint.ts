// The rail's fade into the Doing head (V3.2 T51 U14, U16): a V-shaped gap parallel to the notch.
import { addArrowPath, arrowVerts } from "./geometry";
import type { PathPoint } from "./types";

/**
 * Over its last `JOINT_FADE` px, measured straight out from the notch's two edges, the rail's opacity
 * falls on an S-curve to `JOINT_MIN`, so the head stands apart with no hard cut.
 */
export const JOINT_FADE = 5;
const JOINT_MIN = 0;
/** Layers in the fade: each step well under a pixel, so it reads as one gradient. */
const JOINT_STEPS = 8;

/** The rail's opacity (0–1) `fromNotch` px out from the notch's edges. */
export function jointFade(fromNotch: number): number {
  const t = Math.min(1, Math.max(0, fromNotch / JOINT_FADE));
  return JOINT_MIN + (1 - JOINT_MIN) * t * t * (3 - 2 * t);
}

type JointLayer = { grow: number; alpha: number };

/**
 * Layer `j` is the rail with the head grown `j / JOINT_STEPS × JOINT_FADE` cut out, so each edge is
 * a V parallel to the notch; the last layer, grown the full fade, is opaque. A point between two
 * edges is under every layer inside it, so each layer's opacity is what takes those up to the
 * S-curve at that point.
 */
function buildLayers(): JointLayer[] {
  const layers: JointLayer[] = [];
  let below = 0;
  for (let j = 0; j <= JOINT_STEPS; j++) {
    const target = j === JOINT_STEPS ? 1 : jointFade(((j + 0.5) / JOINT_STEPS) * JOINT_FADE);
    layers.push({ grow: (j / JOINT_STEPS) * JOINT_FADE, alpha: 1 - (1 - target) / (1 - below) });
    below = target;
  }
  return layers;
}

export const JOINT_LAYERS = buildLayers();

type Rect = { x: number; y: number; w: number; h: number };

/**
 * Run `paint` once per layer, clipped to `rail` minus the grown head and at the layer's share of
 * `alpha`: the rail and the pulse both go through here, so their gap is one shape. `rail` is a
 * straight rail's box, or a turned rail's outline (V3.4 T62).
 */
export function paintThroughJoint(
  ctx: CanvasRenderingContext2D,
  head: { cx: number; cy: number; half: number },
  rail: Rect | PathPoint[],
  alpha: number,
  paint: () => void,
) {
  for (const layer of JOINT_LAYERS) {
    ctx.save();
    ctx.beginPath();
    if (Array.isArray(rail)) {
      rail.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
    } else {
      ctx.rect(rail.x, rail.y, rail.w, rail.h);
    }
    addArrowPath(ctx, arrowVerts(head.cx, head.cy, head.half, layer.grow), head.half);
    ctx.clip("evenodd");
    ctx.globalAlpha = alpha * layer.alpha;
    paint();
    ctx.restore();
  }
}

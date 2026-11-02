import type { PathPoint } from "./types";

function addRoundedPolygon(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  cornerR: number,
) {
  const n = pts.length;
  if (n < 3) return;
  const first = pts[0];
  const last = pts[n - 1];
  ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
  for (let i = 0; i < n; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    ctx.arcTo(curr.x, curr.y, next.x, next.y, cornerR);
  }
  ctx.closePath();
}

export function roundedPolygon(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  cornerR: number,
) {
  ctx.beginPath();
  addRoundedPolygon(ctx, pts, cornerR);
}

/** The notch is 0.404 of `half` deep, the corners cut 0.5 of `half` (T26 D6: 2.02 of 5; T51 U2: 2.5 of 5). */
const ARROW_NOTCH_FRAC = 0.404;
const ARROW_CUT_FRAC = 0.5;

function norm(x: number, y: number): { x: number; y: number } {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
}

/**
 * The Doing end (V3.2 T51): the list mark's notched arrowhead (T26 D3–D6) at twice the size,
 * pointing down the rail and centred on (cx, cy). `half` is half its width and length: tails at
 * (cx ± half, cy − half), tip at (cx, cy + half). Order: tip, right tail, notch, left tail.
 * `grow` moves every edge outward by that many px (negative = inward), keeping the angles.
 */
export function arrowVerts(cx: number, cy: number, half: number, grow = 0): PathPoint[] {
  const v: PathPoint[] = [
    { x: cx, y: cy + half },
    { x: cx + half, y: cy - half },
    { x: cx, y: cy - half + half * ARROW_NOTCH_FRAC },
    { x: cx - half, y: cy - half },
  ];
  if (grow === 0) return v;
  // Each edge's outward normal (this vertex order), then each vertex moved to where its two
  // offset edges meet.
  const normals = v.map((p, i) => {
    const q = v[(i + 1) % v.length];
    return norm(-(q.y - p.y), q.x - p.x);
  });
  return v.map((p, i) => {
    const a = normals[(i + v.length - 1) % v.length];
    const b = normals[i];
    const k = grow / (1 + a.x * b.x + a.y * b.y);
    return { x: p.x + (a.x + b.x) * k, y: p.y + (a.y + b.y) * k };
  });
}

/** Distance from the head's centre back to the notch, where the rail meets it. */
export function arrowNotchInset(half: number): number {
  return half - half * ARROW_NOTCH_FRAC;
}

/** Trace the arrowhead: tip and tails rounded like the list mark (quadratic, cut along each edge), the notch sharp. */
export function addArrowPath(ctx: CanvasRenderingContext2D, v: PathPoint[], half: number) {
  const cut = half * ARROW_CUT_FRAC;
  const n = v.length;
  const toward = (from: PathPoint, to: PathPoint) => {
    const u = norm(to.x - from.x, to.y - from.y);
    return { x: from.x + u.x * cut, y: from.y + u.y * cut };
  };
  const start = toward(v[0], v[1]);
  ctx.moveTo(start.x, start.y);
  for (let i = 1; i <= n; i++) {
    const curr = v[i % n];
    if (i % n === 2) {
      ctx.lineTo(curr.x, curr.y); // the notch stays sharp
      continue;
    }
    const inPt = toward(curr, v[i - 1]);
    const outPt = toward(curr, v[(i + 1) % n]);
    ctx.lineTo(inPt.x, inPt.y);
    ctx.quadraticCurveTo(curr.x, curr.y, outPt.x, outPt.y);
  }
  ctx.closePath();
}

/** Both halves of the start circle, each from the bottom junction up to the top. */
export function circleHalves(
  cx: number,
  cy: number,
  r: number,
  steps = 16,
): { left: PathPoint[]; right: PathPoint[] } {
  const left: PathPoint[] = [];
  const right: PathPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const aL = Math.PI / 2 + u * Math.PI;
    const aR = Math.PI / 2 - u * Math.PI;
    left.push({ x: cx + Math.cos(aL) * r, y: cy + Math.sin(aL) * r });
    right.push({ x: cx + Math.cos(aR) * r, y: cy + Math.sin(aR) * r });
  }
  return { left, right };
}

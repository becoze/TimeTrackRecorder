import type { PathPoint } from "./types";

export function addRoundedPolygon(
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

export function diamondVerts(
  cx: number,
  cy: number,
  r: number,
): Array<{ x: number; y: number }> {
  return [
    { x: cx, y: cy - r },
    { x: cx + r, y: cy },
    { x: cx, y: cy + r },
    { x: cx - r, y: cy },
  ];
}

function norm(x: number, y: number): { x: number; y: number } {
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
}

/** Flattened rounded-diamond stroke, clockwise from the top vertex. */
export function roundedDiamondPolyline(
  cx: number,
  cy: number,
  r: number,
  cr: number,
): PathPoint[] {
  const V = diamondVerts(cx, cy, r);
  const out: PathPoint[] = [];
  const arcN = 6;
  for (let i = 0; i < 4; i++) {
    const prev = V[(i + 3) % 4];
    const curr = V[i];
    const next = V[(i + 1) % 4];
    const uIn = norm(curr.x - prev.x, curr.y - prev.y);
    const uOut = norm(next.x - curr.x, next.y - curr.y);
    const p0 = { x: curr.x - uIn.x * cr, y: curr.y - uIn.y * cr };
    const p1 = { x: curr.x + uOut.x * cr, y: curr.y + uOut.y * cr };
    const rot = { x: uIn.y, y: -uIn.x };
    const cc = { x: p0.x + rot.x * cr, y: p0.y + rot.y * cr };
    const a0 = Math.atan2(p0.y - cc.y, p0.x - cc.x);
    const a1 = Math.atan2(p1.y - cc.y, p1.x - cc.x);
    let da = a1 - a0;
    while (da > 0) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    for (let k = 0; k <= arcN; k++) {
      const t = a0 + (da * k) / arcN;
      out.push({ x: cc.x + Math.cos(t) * cr, y: cc.y + Math.sin(t) * cr });
    }
  }
  return out;
}

function walkTo(
  ring: PathPoint[],
  from: number,
  to: number,
  dir: 1 | -1,
): PathPoint[] {
  const n = ring.length;
  const out: PathPoint[] = [ring[from]!];
  let i = from;
  const guard = n + 2;
  for (let s = 0; s < guard; s++) {
    i = (i + dir + n) % n;
    out.push(ring[i]!);
    if (i === to) break;
  }
  return out;
}

/** Both halves of the diamond, each from the top junction down to the bottom. */
export function diamondHalves(
  cx: number,
  cy: number,
  r: number,
  cr: number,
): { left: PathPoint[]; right: PathPoint[] } {
  const ring = roundedDiamondPolyline(cx, cy, r, cr);
  let topI = 0;
  let botI = 0;
  for (let i = 1; i < ring.length; i++) {
    if (ring[i].y < ring[topI].y) topI = i;
    if (ring[i].y > ring[botI].y) botI = i;
  }
  return {
    right: walkTo(ring, topI, botI, 1),
    left: walkTo(ring, topI, botI, -1),
  };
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

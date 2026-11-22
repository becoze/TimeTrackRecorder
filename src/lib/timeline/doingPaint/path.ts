import type { PathPoint } from "./types";

export function pathLength(pts: PathPoint[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) {
    n += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return n;
}

/** Point at `dist` along `pts`. Extrapolates before 0 and after the end. */
export function pointAt(
  pts: PathPoint[],
  dist: number,
): { x: number; y: number; dx: number; dy: number } {
  if (pts.length === 0) return { x: 0, y: 0, dx: 0, dy: 1 };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, dx: 0, dy: 1 };
  const total = pathLength(pts);
  if (total < 1e-6) {
    return { x: pts[0].x, y: pts[0].y, dx: 0, dy: 1 };
  }
  if (dist < 0) {
    const a = pts[0];
    const b = pts[1];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const dx = (b.x - a.x) / len;
    const dy = (b.y - a.y) / len;
    return { x: a.x + dx * dist, y: a.y + dy * dist, dx, dy };
  }
  if (dist >= total) {
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const dx = (b.x - a.x) / len;
    const dy = (b.y - a.y) / len;
    const extra = dist - total;
    return { x: b.x + dx * extra, y: b.y + dy * extra, dx, dy };
  }
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + len >= dist) {
      const u = (dist - acc) / (len || 1);
      const dx = (b.x - a.x) / (len || 1);
      const dy = (b.y - a.y) / (len || 1);
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, dx, dy };
    }
    acc += len;
  }
  const last = pts[pts.length - 1];
  return { x: last.x, y: last.y, dx: 0, dy: 1 };
}

export function offsetPoint(
  p: { x: number; y: number; dx: number; dy: number },
  side: 1 | -1,
  dist: number,
): { x: number; y: number; dx: number; dy: number } {
  const nx = -p.dy * side;
  const ny = p.dx * side;
  return { x: p.x + nx * dist, y: p.y + ny * dist, dx: p.dx, dy: p.dy };
}

export function offsetRibbon(
  pts: PathPoint[],
  side: 1 | -1,
  dist: number,
  halfW: number,
): PathPoint[] {
  const total = pathLength(pts);
  const n = Math.max(2, Math.ceil(total / 4));
  const plus: PathPoint[] = [];
  const minus: PathPoint[] = [];
  for (let i = 0; i <= n; i++) {
    const p = offsetPoint(pointAt(pts, (total * i) / n), side, dist);
    plus.push({ x: p.x - p.dy * halfW, y: p.y + p.dx * halfW });
    minus.push({ x: p.x + p.dy * halfW, y: p.y - p.dx * halfW });
  }
  return [...plus, ...minus.reverse()];
}

/** The stretch of `pts` from `d0` to `d1` px along it (clamped to the path), as a polyline. */
export function cutPath(pts: PathPoint[], d0: number, d1: number): PathPoint[] {
  const total = pathLength(pts);
  const from = Math.max(0, Math.min(total, d0));
  const to = Math.max(from, Math.min(total, d1));
  const out: PathPoint[] = [];
  const a = pointAt(pts, from);
  out.push({ x: a.x, y: a.y });
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (acc > from && acc < to) out.push(pts[i]);
  }
  const b = pointAt(pts, to);
  out.push({ x: b.x, y: b.y });
  return out;
}

/** A closed outline `halfW` either side of `pts` (a rail's own shape, for clipping a turned rail). */
export function railOutline(pts: PathPoint[], halfW: number): PathPoint[] {
  return offsetRibbon(pts, 1, 0, halfW);
}

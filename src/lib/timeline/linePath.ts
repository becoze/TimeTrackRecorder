/**
 * A Line's path between its two stations (V3.4 T62, rule "Drawing"). Same column: straight. Two
 * columns: one smooth S-bend — straight down from the start column, a diagonal never flatter than
 * 45° from vertical while there is room, straight down into the end column; both corners rounded
 * so the tangent never jumps. Stations too close for 45° steepen the diagonal smoothly toward flat.
 *
 * The result is the path sampled as a polyline: the rail is stroked along it, and the hit test,
 * the Doing pulse and trucks use it too. Pure: content pixels in, pixels out.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface LinePath {
  /** The path sampled start → end (corners as short chords). */
  points: Pt[];
}

/** Corner rounding where the bend leaves and enters a column, px (hand-tunable). */
export const BEND_CORNER_PX = 24;
/** Chords per rounded corner in `points`. */
const CORNER_SAMPLES = 8;

/**
 * The bend's centre Y: `turnMin` minutes after the start (null = the middle), on a Line drawn from
 * `y0` to `y1` that lasts `durationMin`.
 */
export function bendCentreY(y0: number, y1: number, turnMin: number | null, durationMin: number): number {
  if (durationMin <= 0) return y0;
  const at = turnMin == null ? durationMin / 2 : Math.min(durationMin, Math.max(0, turnMin));
  return y0 + ((y1 - y0) * at) / durationMin;
}

/** A point `d` px from `from` toward `to`. */
function toward(from: Pt, to: Pt, d: number): Pt {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len === 0) return { ...from };
  return { x: from.x + ((to.x - from.x) * d) / len, y: from.y + ((to.y - from.y) * d) / len };
}

/** Quadratic Bézier sample at t. */
export function quad(p0: Pt, c: Pt, p1: Pt, t: number): Pt {
  const u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y };
}

/**
 * The path from station `a` to station `b` (b below a), bending around `turnY`. The diagonal takes
 * |dx| of height for 45°; with less room it takes what there is (flat at none).
 */
export function linePath(a: Pt, b: Pt, turnY: number): LinePath {
  const dx = b.x - a.x;
  if (Math.abs(dx) < 0.5) {
    return { points: [a, b] };
  }
  const room = Math.max(0, b.y - a.y);
  const height = Math.min(Math.abs(dx), room);
  const centre = Math.min(b.y - height / 2, Math.max(a.y + height / 2, turnY));
  const enter: Pt = { x: a.x, y: centre - height / 2 }; // the corner leaving the start column
  const leave: Pt = { x: b.x, y: centre + height / 2 }; // the corner entering the end column
  const diagonal = Math.hypot(dx, height);
  // Each corner rounds over at most half the diagonal and no more than its straight leg.
  const r1 = Math.min(BEND_CORNER_PX, diagonal / 2, enter.y - a.y);
  const r2 = Math.min(BEND_CORNER_PX, diagonal / 2, b.y - leave.y);

  const in1 = { x: a.x, y: enter.y - r1 };
  const out1 = toward(enter, leave, r1);
  const in2 = toward(leave, enter, r2);
  const out2 = { x: b.x, y: leave.y + r2 };

  const corner = (p0: Pt, c: Pt, p1: Pt) =>
    Array.from({ length: CORNER_SAMPLES - 1 }, (_, i) => quad(p0, c, p1, (i + 1) / CORNER_SAMPLES));
  const points = [a, in1, ...corner(in1, enter, out1), out1, in2, ...corner(in2, leave, out2), out2, b];
  return { points: points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y) };
}

/**
 * The path's X at `y` (it always runs downward, so X is a function of Y); outside the path, the
 * nearer end's X. A flat stretch answers with its first point.
 */
export function xAtY(points: Pt[], y: number): number {
  if (y <= points[0].y) return points[0].x;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (y <= b.y) return b.y === a.y ? a.x : a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
  }
  return points[points.length - 1].x;
}

/** The part of the path between two Ys (either order), as a polyline from the upper one down. */
export function sliceY(points: Pt[], yA: number, yB: number): Pt[] {
  const top = Math.min(yA, yB);
  const bot = Math.max(yA, yB);
  const inner = points.filter((p) => p.y > top && p.y < bot);
  return [{ x: xAtY(points, top), y: top }, ...inner, { x: xAtY(points, bot), y: bot }];
}

/** The shortest distance from `p` to the path (to any of its chords). */
export function distanceToPath(points: Pt[], p: Pt): number {
  return nearestOnPath(points, p).d;
}

/** The path's point nearest `p`: its distance, and how far along the path it is (arc length, px). */
export function nearestOnPath(points: Pt[], p: Pt): { d: number; at: number } {
  let best = { d: Infinity, at: 0 };
  let run = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const len = Math.sqrt(len2);
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    if (d < best.d) best = { d, at: run + t * len };
    run += len;
  }
  return best;
}

/** The stretch of the path from arc length `from` to `to` (px along it), as a polyline. */
export function stretchOf(points: Pt[], from: number, to: number): Pt[] {
  const out: Pt[] = [];
  let run = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const lo = Math.max(from, run);
    const hi = Math.min(to, run + len);
    if (hi > lo && len > 0) {
      const at = (u: number) => ({ x: a.x + ((b.x - a.x) * (u - run)) / len, y: a.y + ((b.y - a.y) * (u - run)) / len });
      if (out.length === 0) out.push(at(lo));
      out.push(at(hi));
    }
    run += len;
  }
  return out;
}

/**
 * Which way the path runs under something riding it at `y`, `reach` px long each way, like a train
 * car on a track (V3.4 T79 Q2): from the path's point `reach` px back to its point `reach` px on,
 * stopped at its ends. Radians: 0 straight down, positive to the right. The direction at one point
 * would snap where a bend closes just before the path's end, and step at every chord.
 */
export function turnAtY(points: Pt[], y: number, reach: number): number {
  const { at } = nearestOnPath(points, { x: xAtY(points, y), y });
  const ride = stretchOf(points, at - reach, at + reach);
  if (ride.length === 0) return 0;
  const from = ride[0];
  const to = ride[ride.length - 1];
  return Math.atan2(to.x - from.x, to.y - from.y);
}

/** Where two paths' centre lines cross (each crossing once, a corner too; parallel chords never). */
export function crossingsOf(p: Pt[], q: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 1; i < p.length; i++) {
    for (let j = 1; j < q.length; j++) {
      const hit = chordCrossing(p[i - 1], p[i], q[j - 1], q[j]);
      if (hit) out.push(hit);
    }
  }
  return out;
}

function chordCrossing(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
  const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
  // A meeting at a chord's end counts, at its start doesn't: a crossing at a corner counts once.
  if (t <= 0 || t > 1 || u <= 0 || u > 1) return null;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

/**
 * Strokes the part of the path between two Ys (the caller sets colour and width): the whole path,
 * clipped to that band of Y, so two parts meet exactly on their shared Y even on a diagonal (a
 * stroke cut square to the path would leave a notch at midnight or at now).
 */
export function strokeRailBetween(ctx: CanvasRenderingContext2D, points: Pt[], yA: number, yB: number): void {
  const top = Math.min(yA, yB);
  const bot = Math.max(yA, yB);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-1e5, top, 2e5, bot - top);
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.beginPath();
  tracePolyline(ctx, points);
  ctx.stroke();
  ctx.restore();
}

/** Traces a polyline onto a canvas context (the caller strokes it). */
function tracePolyline(ctx: CanvasRenderingContext2D, points: Pt[]): void {
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
}

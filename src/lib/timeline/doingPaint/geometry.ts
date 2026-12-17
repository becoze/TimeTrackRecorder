import { quad, turnAtY, xAtY } from "../linePath";
import type { ArrowHead, PathPoint } from "./types";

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

/** One step of the arrowhead's outline: move, line, quadratic curve (through `c`), close. */
type ArrowStep =
  | { op: "M" | "L"; x: number; y: number }
  | { op: "Q"; cx: number; cy: number; x: number; y: number }
  | { op: "Z" };

/**
 * The arrowhead's outline, the one source of its shape (V3.4 T59 Q13): tip and tails rounded like
 * the list mark (quadratic, cut along each edge), the notch sharp. The canvas traces it
 * (`addArrowPath`); the list mark and the property editor's station write it as SVG
 * (`arrowSvgPath`). Each user picks its own direction, size and look.
 */
function arrowOutline(v: PathPoint[], half: number): ArrowStep[] {
  const cut = half * ARROW_CUT_FRAC;
  const n = v.length;
  const toward = (from: PathPoint, to: PathPoint) => {
    const u = norm(to.x - from.x, to.y - from.y);
    return { x: from.x + u.x * cut, y: from.y + u.y * cut };
  };
  const start = toward(v[0], v[1]);
  const steps: ArrowStep[] = [{ op: "M", x: start.x, y: start.y }];
  for (let i = 1; i <= n; i++) {
    const curr = v[i % n];
    if (i % n === 2) {
      steps.push({ op: "L", x: curr.x, y: curr.y }); // the notch stays sharp
      continue;
    }
    const inPt = toward(curr, v[i - 1]);
    const outPt = toward(curr, v[(i + 1) % n]);
    steps.push({ op: "L", x: inPt.x, y: inPt.y }, { op: "Q", cx: curr.x, cy: curr.y, x: outPt.x, y: outPt.y });
  }
  steps.push({ op: "Z" });
  return steps;
}

/** Trace the arrowhead on the canvas (its outline, `arrowOutline`). */
export function addArrowPath(ctx: CanvasRenderingContext2D, v: PathPoint[], half: number) {
  for (const s of arrowOutline(v, half)) {
    if (s.op === "M") ctx.moveTo(s.x, s.y);
    else if (s.op === "L") ctx.lineTo(s.x, s.y);
    else if (s.op === "Q") ctx.quadraticCurveTo(s.cx, s.cy, s.x, s.y);
    else ctx.closePath();
  }
}

/**
 * The canvas's Doing head at `y` on its Line (V3.4 T79): on a turned Line's path and along it, as a
 * train car its own length would ride it (Q2); on a straight one, straight down at `cx`. Everything
 * of the head's shape (the head, the joint, the pulse, the Red outline, the now line's gap) is drawn
 * from this one head, so it all turns together.
 */
export function headAt(rail: PathPoint[] | undefined, cx: number, y: number, half: number): ArrowHead {
  if (!rail) return { cx, cy: y, half, turn: 0 };
  return { cx: xAtY(rail, y), cy: y, half, turn: turnAtY(rail, y, half) };
}

/** The head's corners (`arrowVerts`' order), each edge `grow` px out, turned about its centre. */
export function headVerts({ cx, cy, half, turn }: ArrowHead, grow = 0): PathPoint[] {
  const v = arrowVerts(cx, cy, half, grow);
  if (turn === 0) return v;
  const sin = Math.sin(turn);
  const cos = Math.cos(turn);
  return v.map((p) => ({ x: cx + (p.x - cx) * cos + (p.y - cy) * sin, y: cy + (p.y - cy) * cos - (p.x - cx) * sin }));
}

/** Trace the head on the canvas, each edge `grow` px out (negative = in). */
export function traceHead(ctx: CanvasRenderingContext2D, head: ArrowHead, grow = 0) {
  addArrowPath(ctx, headVerts(head, grow), head.half);
}

/** Chords per rounded corner when the outline is measured: within 0.05px of the curve. */
const CORNER_CHORDS = 8;

/** The outline as points, its rounded corners in short chords. */
function outlinePoints(steps: ArrowStep[]): PathPoint[] {
  const pts: PathPoint[] = [];
  for (const s of steps) {
    if (s.op === "Z") continue;
    if (s.op === "Q") {
      const from = pts[pts.length - 1];
      for (let i = 1; i < CORNER_CHORDS; i++) pts.push(quad(from, { x: s.cx, y: s.cy }, s, i / CORNER_CHORDS));
    }
    pts.push({ x: s.x, y: s.y });
  }
  return pts;
}

/** How far left and right the head reaches (X) within `band` px above and below its centre (V3.4 T79 Q5). */
export function headReach(head: ArrowHead, band: number): [number, number] {
  const pts = outlinePoints(arrowOutline(headVerts(head), head.half));
  const xs = pts.filter((p) => Math.abs(p.y - head.cy) <= band).map((p) => p.x);
  pts.forEach((b, i) => {
    const a = pts[(i || pts.length) - 1];
    for (const y of [head.cy - band, head.cy + band]) {
      if (a.y < y !== b.y < y) xs.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
    }
  });
  return [Math.min(...xs), Math.max(...xs)];
}

/** The arrowhead pointing `dir` (down, as on the canvas, or right, as in the list marks). */
export function arrowVertsPointing(cx: number, cy: number, half: number, dir: "down" | "right"): PathPoint[] {
  const v = arrowVerts(cx, cy, half);
  if (dir === "down") return v;
  // A quarter turn: down's offset (dx, dy) becomes (dy, -dx), so the tip goes from below to the right.
  return v.map((p) => ({ x: cx + (p.y - cy), y: cy - (p.x - cx) }));
}

/** The arrowhead as an SVG path `d`, numbers to 1/1000 without trailing zeros. */
export function arrowSvgPath(v: PathPoint[], half: number): string {
  const n = (x: number) => String(Math.round(x * 1000) / 1000);
  return arrowOutline(v, half)
    .map((s) => {
      if (s.op === "Z") return "Z";
      if (s.op === "Q") return `Q${n(s.cx)} ${n(s.cy)} ${n(s.x)} ${n(s.y)}`;
      return `${s.op}${n(s.x)} ${n(s.y)}`;
    })
    .join(" ");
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

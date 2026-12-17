import { prefersReducedMotion } from "../spring";
import { arrowNotchInset, circleHalves, headAt, traceHead } from "./geometry";
import { JOINT_FADE, paintThroughJoint } from "./joint";
import {
  cutPath,
  offsetPoint,
  offsetRibbon,
  pathLength,
  pointAt,
  railOutline,
} from "./path";
import { sliceY } from "../linePath";
import { mixWhite } from "./tint";
import type { ArrowHead, DoingChargeSpec, DoingMetrics, PathPoint } from "./types";

const PULSE_SPEED = 90;
/** How far before the notch the pulse goes through the joint's layers: past the V's arms. */
const JOINT_REACH = JOINT_FADE * 3;
const FADE_BLOCK_LEN = 48;
const FADE_BLOCK_W = 8;
const ON_LINE_GAP_MS = 3000;
const TRUCK_W = 4;
const TRUCK_H = 14;
const TRUCK_GAP_PX = 1.5;
const TRUCK_SPEED = 40;
const TRUCK_SPEEDS = [0.9, 1, 1.1] as const;
const TRUCK_GAP_MIN_MS = 6000;
const TRUCK_GAP_MAX_MS = 10000;
const TRUCK_LEFT_PRELUDE_MS = 6000;
const TRUCK_RIGHT_PRELUDE_MS = 1000;

type Run = { t0: number; speed: number };
type FadeState = { run: Run | null; nextAt: number };
type TruckSide = { runs: Run[]; nextAt: number };
type AoPulse = {
  onLine: FadeState;
  left: TruckSide;
  right: TruckSide;
  sending: boolean;
};

const pulses = new Map<number, AoPulse>();

function emptyFade(now: number): FadeState {
  return { run: null, nextAt: now };
}

function emptyTrucks(now: number): TruckSide {
  return { runs: [], nextAt: now };
}

function fadeMixWhite(t: number): number {
  const u = Math.abs(t - 0.5) * 2;
  const damped = u * u * (3 - 2 * u);
  return 1 - damped;
}

// Reviewed (V3.3 T34, Sonar S2245): Math.random only varies the Doing animation's truck speed
// and spacing. Nothing security-relevant depends on it, so a cryptographic source is not needed.
function pickTruckSpeed(): number {
  return TRUCK_SPEEDS[Math.floor(Math.random() * TRUCK_SPEEDS.length)]!; // eslint-disable-line sonarjs/pseudo-random -- visual jitter only
}

function randGap(): number {
  return TRUCK_GAP_MIN_MS + Math.random() * (TRUCK_GAP_MAX_MS - TRUCK_GAP_MIN_MS); // eslint-disable-line sonarjs/pseudo-random -- visual jitter only
}

function stepRun(
  side: FadeState,
  now: number,
  travel: number,
  speed: number,
  afterGap: () => number,
  canSend: boolean,
): number | null {
  if (!side.run) {
    if (canSend && now >= side.nextAt) {
      side.run = { t0: now, speed };
    } else {
      return null;
    }
  }
  const head = ((now - side.run.t0) / 1000) * side.run.speed;
  if (head >= travel) {
    side.run = null;
    side.nextAt = now + afterGap();
    return null;
  }
  return head;
}

/** Send on interval from spawn; many trucks may share a side. */
function stepTrucks(
  side: TruckSide,
  now: number,
  travel: number,
  canSend: boolean,
): number[] {
  if (canSend && now >= side.nextAt) {
    side.runs.push({ t0: now, speed: TRUCK_SPEED * pickTruckSpeed() });
    side.nextAt = now + randGap();
  }
  const heads: number[] = [];
  const live: Run[] = [];
  for (const run of side.runs) {
    const head = ((now - run.t0) / 1000) * run.speed;
    if (head >= travel) continue;
    live.push(run);
    heads.push(head);
  }
  side.runs = live;
  return heads;
}

function inFade(pulseCoord: number, head: number): number | null {
  const tail = head - FADE_BLOCK_LEN;
  if (pulseCoord < tail || pulseCoord > head) return null;
  return (pulseCoord - tail) / FADE_BLOCK_LEN;
}

/**
 * Stroke a polyline; colour from pulse coordinate along the path. Segments past `near.from` are
 * gathered and handed to `near.paint` in one go.
 */
function paintFadeMapped(
  ctx: CanvasRenderingContext2D,
  pts: PathPoint[],
  colour: string,
  head: number,
  pulseAt: (dist: number) => number,
  width: number,
  near?: { from: number; paint: (stroke: () => void) => void },
) {
  const total = pathLength(pts);
  if (total < 1 || pts.length < 2) return;
  const steps = Math.max(8, Math.ceil(total / 2));
  ctx.lineCap = "butt";
  ctx.lineWidth = width;
  const nearStrokes: (() => void)[] = [];
  for (let i = 0; i < steps; i++) {
    const d0 = (total * i) / steps;
    const d1 = (total * (i + 1)) / steps;
    const tMid = inFade(pulseAt((d0 + d1) / 2), head);
    if (tMid == null) continue;
    const p0 = pointAt(pts, d0);
    const p1 = pointAt(pts, d1);
    const strokeStyle = mixWhite(colour, fadeMixWhite(tMid));
    const stroke = () => {
      ctx.strokeStyle = strokeStyle;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    };
    if (near && d1 > near.from) nearStrokes.push(stroke);
    else stroke();
  }
  if (near && nearStrokes.length > 0) near.paint(() => nearStrokes.forEach((stroke) => stroke()));
}

function clipCircleStroke(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  strokeW: number,
) {
  const rOut = r + strokeW / 2 + 0.5;
  const rIn = Math.max(0.5, r - strokeW / 2);
  ctx.beginPath();
  ctx.arc(cx, cy, rOut, 0, Math.PI * 2);
  ctx.arc(cx, cy, rIn, 0, Math.PI * 2, true);
  ctx.clip("evenodd");
}

/** The solid head, 1px in from its edge, so the band passing through keeps the edge in colour (V3.2 T51 F1). */
function clipHead(ctx: CanvasRenderingContext2D, arrow: ArrowHead) {
  ctx.beginPath();
  traceHead(ctx, arrow, -1);
  ctx.clip();
}

function clipRail(
  ctx: CanvasRenderingContext2D,
  cx: number,
  innerY0: number,
  innerY1: number,
  lineW: number,
) {
  const top = Math.min(innerY0, innerY1);
  const bot = Math.max(innerY0, innerY1);
  ctx.beginPath();
  ctx.rect(cx - lineW / 2 - 0.5, top, lineW + 1, Math.max(1, bot - top));
  ctx.clip();
}

/** Clip to a closed outline (a turned rail's own shape). */
function clipOutline(ctx: CanvasRenderingContext2D, poly: PathPoint[]) {
  ctx.beginPath();
  poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip();
}

function clipRibbon(
  ctx: CanvasRenderingContext2D,
  pts: PathPoint[],
  side: 1 | -1,
  dist: number,
) {
  const poly = offsetRibbon(pts, side, dist, TRUCK_W / 2 + 1);
  if (poly.length < 4) return;
  ctx.beginPath();
  ctx.moveTo(poly[0].x, poly[0].y);
  for (let i = 1; i < poly.length; i++) {
    ctx.lineTo(poly[i].x, poly[i].y);
  }
  ctx.closePath();
  ctx.clip();
}

function paintTruck(
  ctx: CanvasRenderingContext2D,
  p: { x: number; y: number; dx: number; dy: number },
  colour: string,
) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(Math.atan2(p.dy, p.dx));
  ctx.fillStyle = colour;
  ctx.fillRect(-TRUCK_H / 2, -TRUCK_W / 2, TRUCK_H, TRUCK_W);
  ctx.restore();
}

function railPts(cx: number, y0: number, y1: number): PathPoint[] {
  return [
    { x: cx, y: y0 },
    { x: cx, y: y1 },
  ];
}

/** Activities with charge state (sending, or still draining after Doing stopped). */
export function chargingIds(): number[] {
  return [...pulses.keys()];
}

export function hasDoingCharge(aoId: number): boolean {
  return pulses.has(aoId);
}

function chargeIdle(st: AoPulse): boolean {
  return (
    st.onLine.run == null && st.left.runs.length === 0 && st.right.runs.length === 0
  );
}

function armDoingOn(st: AoPulse, now: number): void {
  st.left.nextAt = now + TRUCK_LEFT_PRELUDE_MS;
  st.right.nextAt = now + TRUCK_RIGHT_PRELUDE_MS;
  if (!st.onLine.run) st.onLine.nextAt = now;
}

/** This activity's charge state, created on first paint (or if an older shape is found). */
function pulseFor(aoId: number, nowMs: number): AoPulse {
  const st = pulses.get(aoId);
  if (st && Array.isArray(st.left.runs) && Array.isArray(st.right.runs)) return st;
  const fresh: AoPulse = {
    onLine: emptyFade(nowMs),
    left: emptyTrucks(nowMs),
    right: emptyTrucks(nowMs),
    sending: false,
  };
  pulses.set(aoId, fresh);
  return fresh;
}

/** The fade block running down the rail, carried round the start ring and on through the end arrowhead when wrapped. */
function paintOnLineFade(spec: DoingChargeSpec, rail: PathPoint[], head: number, L: number): void {
  const { ctx, colour, cx, y0, y1, wrapStart, wrapEnd } = spec;
  const m: DoingMetrics = spec.metrics;
  const startInset = wrapStart ? m.dotR : 0;
  const endInset = wrapEnd ? arrowNotchInset(m.headR) : 0;
  const ySign = y1 >= y0 ? 1 : -1;
  const innerY0 = y0 + ySign * startInset;
  const innerY1 = y1 - ySign * endInset;
  // A turned rail (V3.4 T62): its own outline for the clips, its ends where the path is.
  const turned = spec.rail != null;
  const x0 = rail[0].x;
  const arrow = headAt(spec.rail, cx, y1, m.headR);

  ctx.save();
  if (turned) clipOutline(ctx, railOutline(cutPath(rail, startInset, L - endInset), m.lineW / 2 + 0.5));
  else clipRail(ctx, cx, innerY0, innerY1, m.lineW);
  // Near the head the pulse goes through the joint's layers with the rail, so the V gap never
  // flashes solid (T51 U15, U16); the reach clears the V's arms at the rail's edges.
  const railBox = turned
    ? railOutline(rail, m.lineW / 2 + 0.5)
    : { x: cx - m.lineW / 2, y: Math.min(y0, y1), w: m.lineW, h: Math.abs(y1 - y0) };
  const near = wrapEnd
    ? { from: L - endInset - JOINT_REACH, paint: (stroke: () => void) => paintThroughJoint(ctx, arrow, railBox, 1, stroke) }
    : undefined;
  paintFadeMapped(ctx, rail, colour, head, (d) => d, FADE_BLOCK_W, near);
  ctx.restore();

  if (wrapStart) {
    const halves = circleHalves(x0, y0, m.dotR);
    ctx.save();
    clipCircleStroke(ctx, x0, y0, m.dotR, m.ringW);
    for (const side of [halves.left, halves.right]) {
      paintFadeMapped(ctx, side, colour, head, (d) => startInset - d, FADE_BLOCK_W);
    }
    ctx.restore();
  }
  if (wrapEnd) {
    // On through the head, notch to tip along its axis (V3.4 T79), across its full width (T51 F1).
    const { cx: hx, cy: hy, half, turn } = arrow;
    const dx = Math.sin(turn) * half;
    const dy = Math.cos(turn) * half;
    // A point d down the head's axis is rail position L − half + d, so the band runs on unbroken.
    const across = [{ x: hx - dx, y: hy - dy }, { x: hx + dx, y: hy + dy }];
    ctx.save();
    clipHead(ctx, arrow);
    paintFadeMapped(ctx, across, colour, head, (d) => L - half + d, half * 2 + 2);
    ctx.restore();
  }
}

/** The trucks on one side of the rail (-1 left, 1 right), clipped to their ribbon. */
function paintTruckSide(
  ctx: CanvasRenderingContext2D,
  full: PathPoint[],
  heads: number[],
  side: 1 | -1,
  offset: number,
  colour: string,
): void {
  if (heads.length === 0) return;
  ctx.save();
  clipRibbon(ctx, full, side, offset);
  for (const head of heads) {
    paintTruck(ctx, offsetPoint(pointAt(full, head - TRUCK_H / 2), side, offset), colour);
  }
  ctx.restore();
}

export function paintDoingCharge(spec: DoingChargeSpec): void {
  if (prefersReducedMotion()) return;
  const { ctx, aoId, colour, cx, y0, y1, nowMs, sending } = spec;
  const rail = spec.rail ? sliceY(spec.rail, y0, y1) : railPts(cx, y0, y1);
  const L = spec.rail ? pathLength(rail) : Math.abs(y1 - y0);
  if (L < 4) return;

  const st = pulseFor(aoId, nowMs);
  if (sending && !st.sending) armDoingOn(st, nowMs);
  st.sending = sending;

  const head = stepRun(
    st.onLine,
    nowMs,
    L + FADE_BLOCK_LEN,
    PULSE_SPEED,
    () => ON_LINE_GAP_MS,
    sending,
  );
  if (head != null) paintOnLineFade(spec, rail, head, L);

  // The trucks end level with the head's tails (T51 Q5); a Doing shorter than that has none.
  const truckLen = L - (spec.wrapEnd ? spec.metrics.headR : 0);
  const full = spec.rail
    ? cutPath(rail, 0, Math.max(0, truckLen))
    : railPts(cx, y0, y0 + Math.sign(y1 - y0) * Math.max(0, truckLen));
  const truckTravel = Math.max(0, truckLen) + TRUCK_H;
  const offset = spec.metrics.lineW / 2 + TRUCK_GAP_PX + TRUCK_W / 2;
  const leftHeads = stepTrucks(st.left, nowMs, truckTravel, sending);
  const rightHeads = stepTrucks(st.right, nowMs, truckTravel, sending);
  if (truckLen > 0) {
    paintTruckSide(ctx, full, leftHeads, -1, offset, colour);
    paintTruckSide(ctx, full, rightHeads, 1, offset, colour);
  }

  if (!sending && chargeIdle(st)) pulses.delete(aoId);
}

export function pruneDoingCharge(liveIds: { has(id: number): boolean }): void {
  for (const id of pulses.keys()) {
    if (!liveIds.has(id)) pulses.delete(id);
  }
}

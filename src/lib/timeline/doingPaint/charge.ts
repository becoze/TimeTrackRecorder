import { prefersReducedMotion } from "../spring";
import {
  addRoundedPolygon,
  circleHalves,
  diamondHalves,
  diamondVerts,
} from "./geometry";
import {
  offsetPoint,
  offsetRibbon,
  pathLength,
  pointAt,
} from "./path";
import type { DoingChargeSpec, DoingMetrics, PathPoint } from "./types";

export const PULSE_SPEED = 90;
export const FADE_BLOCK_LEN = 48;
export const FADE_BLOCK_W = 8;
export const ON_LINE_GAP_MS = 3000;
export const TRUCK_W = 4;
export const TRUCK_H = 14;
export const TRUCK_GAP_PX = 1.5;
export const TRUCK_SPEED = 40;
export const TRUCK_SPEEDS = [0.9, 1, 1.1] as const;
export const TRUCK_GAP_MIN_MS = 6000;
export const TRUCK_GAP_MAX_MS = 10000;
export const TRUCK_LEFT_PRELUDE_MS = 6000;
export const TRUCK_RIGHT_PRELUDE_MS = 1000;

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

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const v = Number.parseInt(n.slice(0, 6), 16);
  if (!Number.isFinite(v)) return { r: 174, g: 189, b: 195 };
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

function mixRgb(ao: string, whiteAmt: number): string {
  const { r, g, b } = hexToRgb(ao);
  const t = Math.min(1, Math.max(0, whiteAmt));
  const R = Math.round(r + (255 - r) * t);
  const G = Math.round(g + (255 - g) * t);
  const B = Math.round(b + (255 - b) * t);
  return `rgb(${R},${G},${B})`;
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

/** Stroke a polyline; colour from pulse coordinate along the path. */
function paintFadeMapped(
  ctx: CanvasRenderingContext2D,
  pts: PathPoint[],
  colour: string,
  head: number,
  pulseAt: (dist: number) => number,
  width: number,
) {
  const total = pathLength(pts);
  if (total < 1 || pts.length < 2) return;
  const steps = Math.max(8, Math.ceil(total / 2));
  ctx.lineCap = "butt";
  ctx.lineWidth = width;
  for (let i = 0; i < steps; i++) {
    const d0 = (total * i) / steps;
    const d1 = (total * (i + 1)) / steps;
    const tMid = inFade(pulseAt((d0 + d1) / 2), head);
    if (tMid == null) continue;
    const p0 = pointAt(pts, d0);
    const p1 = pointAt(pts, d1);
    ctx.strokeStyle = mixRgb(colour, fadeMixWhite(tMid));
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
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

function clipDiamondStroke(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  cr: number,
  strokeW: number,
) {
  const rOut = r + strokeW / 2 + 0.5;
  const rIn = Math.max(1, r - strokeW / 2);
  ctx.beginPath();
  addRoundedPolygon(
    ctx,
    diamondVerts(cx, cy, rOut),
    Math.max(0.5, cr * (rOut / r)),
  );
  addRoundedPolygon(
    ctx,
    diamondVerts(cx, cy, rIn),
    Math.max(0.5, cr * (rIn / r)),
  );
  ctx.clip("evenodd");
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

/** The fade block running down the rail, carried round the start ring and the end diamond when wrapped. */
function paintOnLineFade(spec: DoingChargeSpec, head: number, L: number): void {
  const { ctx, colour, cx, y0, y1, wrapStart, wrapEnd } = spec;
  const m: DoingMetrics = spec.metrics;
  const startInset = wrapStart ? m.dotR : 0;
  const endInset = wrapEnd ? m.diamondR : 0;
  const ySign = y1 >= y0 ? 1 : -1;
  const innerY0 = y0 + ySign * startInset;
  const innerY1 = y1 - ySign * endInset;

  const rail = railPts(cx, y0, y1);
  ctx.save();
  clipRail(ctx, cx, innerY0, innerY1, m.lineW);
  paintFadeMapped(ctx, rail, colour, head, (d) => d, FADE_BLOCK_W);
  ctx.restore();

  if (wrapStart) {
    const halves = circleHalves(cx, y0, m.dotR);
    ctx.save();
    clipCircleStroke(ctx, cx, y0, m.dotR, m.ringW);
    for (const side of [halves.left, halves.right]) {
      paintFadeMapped(ctx, side, colour, head, (d) => startInset - d, FADE_BLOCK_W);
    }
    ctx.restore();
  }
  if (wrapEnd) {
    const cr = m.diamondR * m.roundFrac;
    const halves = diamondHalves(cx, y1, m.diamondR, cr);
    ctx.save();
    clipDiamondStroke(ctx, cx, y1, m.diamondR, cr, m.ringW);
    const junction = L - endInset;
    for (const side of [halves.left, halves.right]) {
      paintFadeMapped(ctx, side, colour, head, (d) => junction + d, FADE_BLOCK_W);
    }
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
  const L = Math.abs(y1 - y0);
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
  if (head != null) paintOnLineFade(spec, head, L);

  const full = railPts(cx, y0, y1);
  const truckTravel = L + TRUCK_H;
  const offset = spec.metrics.lineW / 2 + TRUCK_GAP_PX + TRUCK_W / 2;
  const leftHeads = stepTrucks(st.left, nowMs, truckTravel, sending);
  const rightHeads = stepTrucks(st.right, nowMs, truckTravel, sending);
  paintTruckSide(ctx, full, leftHeads, -1, offset, colour);
  paintTruckSide(ctx, full, rightHeads, 1, offset, colour);

  if (!sending && chargeIdle(st)) pulses.delete(aoId);
}

export function pruneDoingCharge(liveIds: { has(id: number): boolean }): void {
  for (const id of pulses.keys()) {
    if (!liveIds.has(id)) pulses.delete(id);
  }
}

// Home's plan wash (V3.3 T41, moved from TimelineCanvas): what lies ahead of now is painted in a
// washed colour; the elapsed part of a Line that contains now is painted as Doing.
import { DOT_RADIUS, LINE_STROKE_W } from "./canvasKit/metrics";
import { paintStationRing } from "./canvasKit/paintStation";
import { paintDoingChrome } from "./doingPaint/chrome";
import type { DoingChromeSpec, DoingMetrics } from "./doingPaint/types";
import type { JunctionNode } from "./junctionLayout";
import { sliceY, strokeRailBetween, xAtY, type Pt } from "./linePath";

/** One mix, 40% toward white. Same station paint as a normal disc — not a second stroke. */
export function washPlanColour(fill: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(fill.trim());
  if (!m) return fill;
  const n = Number.parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c * 0.6 + 255 * 0.4);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `rgb(${r}, ${g}, ${b})`;
}

/** A future junction node: its colours washed. */
export function washNode(node: JunctionNode): JunctionNode {
  return {
    ...node,
    segments: node.segments.map((seg) => ({ ...seg, colour: washPlanColour(seg.colour) })),
  };
}

/**
 * The washed rail from y0 to y1: straight down `e.spine`, or along a turned Line's path (V3.4 T62).
 * `fromHead`: it starts under a Doing head at y0, so there it is cut square to the Line, as the
 * elapsed part is (V3.4 T79 Q7), not level.
 */
function paintWashedRail(ctx: CanvasRenderingContext2D, e: PlanEntry, y0: number, y1: number, fromHead = false) {
  const top = Math.min(y0, y1);
  const bot = Math.max(y0, y1);
  if (bot - top < 0.5) return;
  ctx.strokeStyle = washPlanColour(e.colour);
  ctx.lineWidth = LINE_STROKE_W;
  ctx.lineCap = "butt";
  if (e.rail && fromHead) {
    strokeRailBetween(ctx, sliceY(e.rail, top, e.rail[e.rail.length - 1].y), top - LINE_STROKE_W, bot);
    return;
  }
  if (e.rail) {
    strokeRailBetween(ctx, e.rail, top, bot);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(e.spine, top);
  ctx.lineTo(e.spine, bot);
  ctx.stroke();
}

/** Where the activity is at `y`: its path's X when turned, else its spine. */
function xOn(e: PlanEntry, y: number): number {
  return e.rail ? xAtY(e.rail, y) : e.spine;
}

function paintSelectRing(ctx: CanvasRenderingContext2D, x: number, y: number, accent: string) {
  ctx.beginPath();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.arc(x, y, DOT_RADIUS + 3.5, 0, Math.PI * 2);
  ctx.stroke();
}

/** A painted non-Doing activity, as the plan wash needs it. */
export interface PlanEntry {
  spine: number;
  /** A turned Line's whole path (V3.4 T62); absent when straight. */
  rail?: Pt[];
  drawY0: number;
  drawY1: number;
  isDot: boolean;
  /** A start / end disc is painted (not joined, not continued from another day). */
  discAtStart: boolean;
  discAtEnd: boolean;
  startAbs: number;
  endAbs: number;
  nowAbs: number;
  yNow: number;
  colour: string;
  selected: boolean;
  quiet?: boolean;
  selectAccent: string;
  shadowColour: string;
  metrics: DoingMetrics;
  /** The Doing part's selection marks go here to be drawn after the pulse (V3.2 T51 F2). */
  deferSelection?: DoingChromeSpec["deferSelection"];
}

/** Doing chrome ends painted for a Line containing now (they wrap its charge). */
export type DoingWrap = { wrapStart: boolean; wrapEnd: boolean };

/**
 * Wash the future part of an activity, and paint the elapsed part of a Line containing now as
 * Doing. Returns the wrapped ends when Doing chrome was painted.
 */
export function paintPlanEntry(ctx: CanvasRenderingContext2D, e: PlanEntry): DoingWrap | null {
  if (e.isDot) {
    if (e.startAbs >= e.nowAbs && e.discAtStart) paintWashedDisc(ctx, e, e.drawY0);
    return null;
  }
  if (e.startAbs >= e.nowAbs) {
    paintFutureLine(ctx, e);
    return null;
  }
  if (e.endAbs > e.nowAbs) return paintLineAcrossNow(ctx, e);
  return null;
}

function paintWashedDisc(ctx: CanvasRenderingContext2D, e: PlanEntry, y: number) {
  paintStationRing(ctx, xOn(e, y), y, washPlanColour(e.colour), 1);
  if (e.selected) paintSelectRing(ctx, xOn(e, y), y, e.selectAccent);
}

function paintFutureLine(ctx: CanvasRenderingContext2D, e: PlanEntry) {
  paintWashedRail(ctx, e, e.drawY0, e.drawY1);
  if (e.discAtStart) paintStationRing(ctx, xOn(e, e.drawY0), e.drawY0, washPlanColour(e.colour), 1);
  if (e.discAtEnd) paintStationRing(ctx, xOn(e, e.drawY1), e.drawY1, washPlanColour(e.colour), 1);
  if (!e.selected) return;
  if (e.discAtStart) paintSelectRing(ctx, xOn(e, e.drawY0), e.drawY0, e.selectAccent);
  if (e.discAtEnd) paintSelectRing(ctx, xOn(e, e.drawY1), e.drawY1, e.selectAccent);
}

function paintLineAcrossNow(ctx: CanvasRenderingContext2D, e: PlanEntry): DoingWrap | null {
  const futureTop = Math.max(Math.min(e.drawY0, e.drawY1), e.yNow);
  const futureBot = Math.max(e.drawY0, e.drawY1);
  const yElapsedEnd = Math.min(e.drawY1, e.yNow);
  const elapsed = yElapsedEnd - e.drawY0 > 0.5;
  const head = elapsed && Math.abs(yElapsedEnd - e.yNow) < 0.6;
  if (futureBot - futureTop > 0.5) paintWashedRail(ctx, e, futureTop, futureBot, head && !e.quiet);
  if (e.discAtEnd) paintWashedDisc(ctx, e, e.drawY1);
  if (!elapsed || e.quiet) return null;
  const wrap = { wrapStart: e.discAtStart, wrapEnd: head };
  paintDoingChrome({
    ctx,
    colour: e.colour,
    cx: e.spine,
    y0: e.drawY0,
    y1: yElapsedEnd,
    paintStart: wrap.wrapStart,
    paintEnd: wrap.wrapEnd,
    selected: e.selected,
    selectedAccent: e.selectAccent,
    shadowColour: e.shadowColour,
    deferSelection: e.deferSelection,
    alphaMul: 1,
    metrics: e.metrics,
    rail: e.rail,
  });
  return wrap;
}

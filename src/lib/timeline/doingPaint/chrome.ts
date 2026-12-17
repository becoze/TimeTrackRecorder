import { canvasPaper } from "../canvasKit/font";
import { headAt, traceHead } from "./geometry";
import { paintThroughJoint } from "./joint";
import { railOutline } from "./path";
import { sliceY, strokeRailBetween, xAtY } from "../linePath";
import type { ArrowHead, DoingChromeSpec } from "./types";

/**
 * The selection mark's centre line (2px wide): 3.5px out from the start ring, 1.75px from the head.
 * Both leave a Dot's 0.75px gap before the Red (T51 F3, U10).
 */
const SELECT_GAP_RING = 3.5;
const SELECT_GAP_HEAD = 1.75;

/**
 * The raised head (V3.2 T51 U10, U13; blueprint §6's one shadow), in CSS px: the head casts an Ink
 * shadow `SHADOW_DROP` down (light from above), blurred `SHADOW_BLUR`.
 */
const SHADOW_DROP = 3;
const SHADOW_BLUR = 5.25;

/** Where the rail is at `y`: on a turned Line's path, else straight down `cx` (V3.4 T62). */
function xAt(spec: DoingChromeSpec, y: number): number {
  return spec.rail ? xAtY(spec.rail, y) : spec.cx;
}

/** The solid head with its shadow, straight below it however it is turned (V3.4 T79 Q4). Shadow sizes are device pixels, so they take the canvas's own scale. */
function paintRaisedHead(ctx: CanvasRenderingContext2D, spec: DoingChromeSpec, head: ArrowHead) {
  const { colour, shadowColour } = spec;
  const scale = ctx.getTransform().a;
  ctx.save();
  ctx.shadowColor = shadowColour;
  ctx.shadowOffsetY = SHADOW_DROP * scale;
  ctx.shadowBlur = SHADOW_BLUR * scale;
  ctx.beginPath();
  traceHead(ctx, head);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.restore();
}

/**
 * The rail. With the head, it is filled through the joint's layers, so its last `JOINT_FADE` px fade
 * out in a V parallel to the notch (T51 U14, U16); a rail shorter than that is all fade.
 */
function paintRail(spec: DoingChromeSpec, head: ArrowHead) {
  const { ctx, colour, cx, y0, y1, paintEnd, alphaMul, metrics: m } = spec;
  if (spec.rail) {
    paintTurnedRail(spec, spec.rail, head);
    return;
  }
  if (!paintEnd) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = m.lineW;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(cx, y0);
    ctx.lineTo(cx, y1);
    ctx.stroke();
    return;
  }
  // On a straight Line the head points down, so its rail comes from above.
  const rail = { x: cx - m.lineW / 2, y: y0, w: m.lineW, h: y1 - y0 };
  ctx.fillStyle = colour;
  paintThroughJoint(ctx, head, rail, alphaMul, () => ctx.fillRect(rail.x, rail.y, rail.w, rail.h));
}

/** A turned Line's rail: its path's slice, faded into the head the same way through the joint. */
function paintTurnedRail(spec: DoingChromeSpec, rail: NonNullable<DoingChromeSpec["rail"]>, head: ArrowHead) {
  const { ctx, colour, y0, y1, paintEnd, alphaMul, metrics: m } = spec;
  // Under the head it ends square to the Line, not level with now, so on a flat bend no corner of it
  // shows beside the head (V3.4 T79 Q7); the clip leaves room below for that cut.
  const path = paintEnd ? sliceY(rail, rail[0].y, y1) : rail;
  const bottom = paintEnd ? y1 + m.lineW : y1;
  const stroke = () => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = m.lineW;
    ctx.lineCap = "butt";
    strokeRailBetween(ctx, path, y0, bottom);
  };
  if (!paintEnd) {
    stroke();
    return;
  }
  paintThroughJoint(ctx, head, railOutline(rail, m.lineW / 2 + 0.5), alphaMul, stroke);
}

/** The Red selection marks of one Doing: a circle round the start ring, an outline round the head. */
function paintDoingSelection(ctx: CanvasRenderingContext2D, spec: DoingChromeSpec, head: ArrowHead) {
  const { y0, paintStart, paintEnd, selectedAccent, metrics: m } = spec;
  ctx.strokeStyle = selectedAccent;
  ctx.lineWidth = 2;
  if (paintStart) {
    ctx.beginPath();
    ctx.arc(xAt(spec, y0), y0, m.dotR + SELECT_GAP_RING, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (paintEnd) {
    // An outline that follows the head (T51 Q6).
    ctx.beginPath();
    traceHead(ctx, head, SELECT_GAP_HEAD);
    ctx.stroke();
  }
}

export function paintDoingChrome(spec: DoingChromeSpec): void {
  const {
    ctx,
    colour,
    y0,
    paintStart,
    paintEnd,
    selected,
    alphaMul,
    metrics: m,
  } = spec;
  const head = headAt(spec.rail, spec.cx, spec.y1, m.headR);
  ctx.globalAlpha = alphaMul;
  paintRail(spec, head);
  ctx.globalAlpha = 1;

  if (paintStart) {
    const cx = xAt(spec, y0);
    const hole = Math.max(1, m.dotR - m.ringW / 2);
    ctx.globalAlpha = alphaMul;
    ctx.beginPath();
    ctx.fillStyle = canvasPaper();
    ctx.arc(cx, y0, hole, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, y0, m.dotR, 0, Math.PI * 2);
    ctx.strokeStyle = colour;
    ctx.lineWidth = m.ringW;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (paintEnd) {
    // The solid notched arrowhead with its shadow, centred on the end (V3.2 T51 Q1–Q3, U13).
    ctx.globalAlpha = alphaMul;
    paintRaisedHead(ctx, spec, head);
    ctx.globalAlpha = 1;
  }

  if (!selected) return;
  // Handed to the caller to draw last, over the pulse and trucks (T51 F2); else drawn now.
  if (spec.deferSelection) spec.deferSelection((c) => paintDoingSelection(c, spec, head));
  else paintDoingSelection(ctx, spec, head);
}

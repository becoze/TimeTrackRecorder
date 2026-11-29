// Station shapes in a shared column (V3.4 T69): the inset stop, the small Dot ring, the capsule, their
// selection rings, and the marks and Paper edges that run along a Line.
import type { Pt } from "../linePath";
import { canvasPaper } from "./font";
import { DOT_RADIUS, LINE_STROKE_W, RING_STROKE_W } from "./metrics";
import { STOP_R } from "./stationLooks";

/** An inset stop (Q23, Q29): the Line's end rounded, ending colour on top and starting below, a 4px Paper dot. */
export function paintInsetStop(ctx: CanvasRenderingContext2D, x: number, y: number, top: string, bottom: string) {
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.arc(x, y, STOP_R, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = bottom;
  ctx.beginPath();
  ctx.arc(x, y, STOP_R, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = canvasPaper();
  ctx.beginPath();
  ctx.arc(x, y, 2, 0, Math.PI * 2);
  ctx.fill();
}

/** A Dot in a shared column (Q31): a ring a Line wide, Paper inside, a 2.5px outline in its colour. */
export function paintSmallRing(ctx: CanvasRenderingContext2D, x: number, y: number, colour: string) {
  const r = STOP_R - 1.25;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = canvasPaper();
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

function capsulePath(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x0, y - r);
  ctx.lineTo(x1, y - r);
  ctx.arc(x1, y, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x0, y + r);
  ctx.arc(x0, y, r, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
}

/**
 * Joined stations in different slots (Q24): one capsule over them, Paper with an Ink outline as thick
 * as a ring's, and a dot in each joined Line's colour at its slot.
 */
export function paintCapsule(
  ctx: CanvasRenderingContext2D,
  shape: { x0: number; x1: number; y: number },
  dots: { x: number; colour: string }[],
  ink: string,
) {
  capsulePath(ctx, shape.x0, shape.x1, shape.y, DOT_RADIUS - RING_STROKE_W / 2);
  ctx.fillStyle = canvasPaper();
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = RING_STROKE_W;
  ctx.stroke();
  for (const d of dots) {
    ctx.fillStyle = d.colour;
    ctx.beginPath();
    ctx.arc(d.x, shape.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The selected station's 2px Red ring (Q32): hugging a stop or small Dot, around a capsule. */
export function paintShapeSelection(
  ctx: CanvasRenderingContext2D,
  shape: { look: string; x0: number; x1: number; y: number },
  at: number,
  colour: string,
) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  if (shape.look === "capsule") {
    capsulePath(ctx, shape.x0, shape.x1, shape.y, DOT_RADIUS + 2.75);
    ctx.stroke();
    return;
  }
  ctx.beginPath();
  ctx.arc(at, shape.y, LINE_STROKE_W / 2 + 1, 0, Math.PI * 2);
  ctx.stroke();
}

/** A stretch along a Line in Paper: the 2px mark (Q48), or the top Line's edges at a crossing (Q43). */
export function paintAlong(ctx: CanvasRenderingContext2D, pts: Pt[], width: number) {
  if (pts.length < 2) return;
  ctx.strokeStyle = canvasPaper();
  ctx.lineWidth = width;
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.stroke();
}

/** The Paper edges' width: the Line and 2px each side (Q43). */
export const EDGE_W = LINE_STROKE_W + 4;

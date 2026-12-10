// Station shapes in a shared column (V3.4 T69): the inset stop, the small Dot ring, the capsule, their
// selection rings, and the marks and Paper edges that run along a Line.
import type { Pt } from "../linePath";
import { canvasPaper } from "./font";
import { DOT_RADIUS, LINE_STROKE_W, RING_STROKE_W } from "./metrics";
import { CAPSULE_CORNER, CAPSULE_DOT_R, RING_R, STACK_STEP, STOP_R } from "./stationLooks";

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

/** A box round x0 … x1 with corners of radius r, `half` above and below y (a stadium when half is r). */
export function capsulePath(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number, r: number, half: number) {
  const top = y - half + r;
  const bottom = y + half - r;
  ctx.beginPath();
  ctx.moveTo(x0, y - half);
  ctx.lineTo(x1, y - half);
  ctx.arc(x1, top, r, -Math.PI / 2, 0);
  ctx.lineTo(x1 + r, bottom);
  ctx.arc(x1, bottom, r, 0, Math.PI / 2);
  ctx.lineTo(x0, y + half);
  ctx.arc(x0, bottom, r, Math.PI / 2, Math.PI);
  ctx.lineTo(x0 - r, top);
  ctx.arc(x0, top, r, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}

/**
 * Joined stations in different slots (Q24): one capsule over them, Paper with an Ink outline as thick
 * as a ring's, and at each slot a dot per station in its Line's colour, stacked top to bottom, the
 * ending one on top (Q67 f); the capsule as tall as the stack needs (`shape.h`).
 */
export function paintCapsule(
  ctx: CanvasRenderingContext2D,
  shape: { x0: number; x1: number; y: number; h: number },
  slots: { x: number; colours: string[] }[],
  ink: string,
) {
  capsulePath(ctx, shape.x0, shape.x1, shape.y, CAPSULE_CORNER, CAPSULE_CORNER + shape.h - RING_R);
  ctx.fillStyle = canvasPaper();
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = RING_STROKE_W;
  ctx.stroke();
  for (const slot of slots) {
    slot.colours.forEach((colour, i) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(slot.x, shape.y + (i - (slot.colours.length - 1) / 2) * STACK_STEP, CAPSULE_DOT_R, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

/** The selected station's 2px Red ring (Q32): hugging a stop or small Dot, around a capsule. */
export function paintShapeSelection(
  ctx: CanvasRenderingContext2D,
  shape: { look: string; x0: number; x1: number; y: number; h: number },
  at: number,
  colour: string,
) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  if (shape.look === "capsule") {
    const r = DOT_RADIUS + 2.75;
    capsulePath(ctx, shape.x0, shape.x1, shape.y, r, r + shape.h - RING_R);
    ctx.stroke();
    return;
  }
  ctx.beginPath();
  ctx.arc(at, shape.y, LINE_STROKE_W / 2 + 1, 0, Math.PI * 2);
  ctx.stroke();
}

/** Junction mode's second Red ring (V3.4 T65 Q36, Q87): outside the selection ring, a capsule's outline widened. */
export function paintJunctionModeRing(
  ctx: CanvasRenderingContext2D,
  shape: { look: string; x0: number; x1: number; y: number; h: number },
  colour: string,
) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  if (shape.look === "capsule") {
    const r = DOT_RADIUS + 6.75;
    capsulePath(ctx, shape.x0, shape.x1, shape.y, r, r + shape.h - RING_R);
    ctx.stroke();
    return;
  }
  ctx.beginPath();
  ctx.arc(shape.x0, shape.y, shape.look === "ring" ? DOT_RADIUS + 6.75 : STOP_R + 5, 0, Math.PI * 2);
  ctx.stroke();
}

/** A stretch along a Line in Paper: the 2px mark (Q48), or the top Line's edges at a crossing (Q43). */
export function paintAlong(ctx: CanvasRenderingContext2D, pts: Pt[], width: number) {
  if (pts.length < 2) return;
  ctx.strokeStyle = canvasPaper();
  ctx.lineWidth = width;
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  strokePath(ctx, pts);
}

/** A polyline stroked in the context's current style (the join picker's ghosts too). */
export function strokePath(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.stroke();
}

/** The Paper edges' width: the Line and 2px each side (Q43). */
export const EDGE_W = LINE_STROKE_W + 4;

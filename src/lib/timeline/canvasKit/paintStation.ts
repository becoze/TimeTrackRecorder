import { canvasPaper } from "./font";
import { DOT_RADIUS, RING_STROKE_W } from "./metrics";

export function paintStationRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  fill: string,
  alphaMul: number,
) {
  ctx.globalAlpha = alphaMul;
  ctx.beginPath();
  ctx.fillStyle = canvasPaper();
  ctx.arc(cx, cy, DOT_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = fill;
  ctx.lineWidth = RING_STROKE_W;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// Home's now line and the now cluster's mark offset (V3.3 T45: one file, was a 3-file folder).
import { AXIS_WIDTH } from "./canvasKit/metrics";

export type NowMarkOffset = 0;

/** Red now-line + axis chevron. Home only. */
export function paintNowLine(
  ctx: CanvasRenderingContext2D,
  opts: { cssW: number; nowY: number; color: string },
) {
  const { cssW, nowY, color } = opts;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(AXIS_WIDTH, nowY);
  ctx.lineTo(cssW, nowY);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(AXIS_WIDTH - 6, nowY - 5);
  ctx.lineTo(AXIS_WIDTH + 2, nowY);
  ctx.lineTo(AXIS_WIDTH - 6, nowY + 5);
  ctx.closePath();
  ctx.fill();
}

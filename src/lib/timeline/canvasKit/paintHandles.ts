import { drawRoundedRect } from "./draw";
import { canvasPaper } from "./font";
import { DOT_RADIUS, SPINE_X } from "./metrics";

export function paintHandles(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y0: number;
    isDot: boolean;
    fill: string;
  },
) {
  const { x, y0, isDot, fill } = opts;
  if (!isDot) return;

  const cx = x + SPINE_X;
  const topHy = y0 - DOT_RADIUS - 12;
  const botHy = y0 + DOT_RADIUS + 12;
  ctx.fillStyle = fill;
  ctx.strokeStyle = canvasPaper();
  ctx.lineWidth = 1.5;
  for (const yy of [topHy, botHy]) {
    drawRoundedRect(ctx, cx - 6, yy - 2.5, 12, 5, 2);
    ctx.fill();
    ctx.stroke();
  }
}

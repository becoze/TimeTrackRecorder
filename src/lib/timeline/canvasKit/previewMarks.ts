// A Sort preview's marks on the canvas (V3.4 T67 Q24, Q37; CP-37): the watermark under the Lines, "Sort
// preview" and the style's name in Grey in the middle of the area previewed, and four Ink right-angle
// corners over them, framing that area. Both are placed in minutes, so they stay on their stretch of
// the day when the view scrolls or zooms.
import { canvasFont } from "./font";
import { AXIS_WIDTH } from "./metrics";
import type { PaintFrame } from "./paintPasses";

/** A corner's arm, its inset from the canvas edges and the area's ends, its stroke (px). */
const ARM = 22;
const INSET = 6;
const STROKE = 3;
const WATERMARK_ALPHA = 0.22;

/** The watermark: under the Lines, in the middle of the area [from, to] (absolute minutes). */
export function paintPreviewWatermark(frame: PaintFrame, from: number, to: number, styleName: string): void {
  const { ctx } = frame;
  const cx = (AXIS_WIDTH + frame.cssW) / 2;
  const cy = (frame.yView(from) + frame.yView(to)) / 2;
  ctx.save();
  ctx.globalAlpha = WATERMARK_ALPHA;
  ctx.fillStyle = frame.c.muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = canvasFont(40, 700);
  ctx.fillText("Sort preview", cx, cy);
  ctx.font = canvasFont(16, 700);
  ctx.fillText(styleName, cx, cy + 28);
  ctx.restore();
}

/** The four corners round the area [from, to]: over the Lines, inside the canvas right of the axis. */
export function paintPreviewFrame(frame: PaintFrame, from: number, to: number): void {
  const { ctx } = frame;
  const x0 = AXIS_WIDTH + INSET;
  const x1 = frame.cssW - INSET;
  const y0 = frame.yView(from) + INSET;
  const y1 = frame.yView(to) - INSET;
  ctx.save();
  ctx.strokeStyle = frame.c.text;
  ctx.lineWidth = STROKE;
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.beginPath();
  for (const [x, y, dx, dy] of [
    [x0, y0, 1, 1],
    [x1, y0, -1, 1],
    [x0, y1, 1, -1],
    [x1, y1, -1, -1],
  ]) {
    ctx.moveTo(x + dx * ARM, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * ARM);
  }
  ctx.stroke();
  ctx.restore();
}

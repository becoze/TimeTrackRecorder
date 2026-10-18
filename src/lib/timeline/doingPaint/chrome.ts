import { canvasPaper } from "../canvasKit/font";
import { diamondVerts, roundedPolygon } from "./geometry";
import type { DoingChromeSpec, DoingMetrics, PlayHit } from "./types";

function diamondCr(m: DoingMetrics): number {
  return m.diamondR * m.roundFrac;
}

export function paintDoingChrome(spec: DoingChromeSpec): void {
  const {
    ctx,
    colour,
    cx,
    y0,
    y1,
    paintStart,
    paintEnd,
    selected,
    selectedAccent,
    alphaMul,
    metrics: m,
  } = spec;
  const top = Math.min(y0, y1);
  const bot = Math.max(y0, y1);

  ctx.globalAlpha = alphaMul;
  ctx.strokeStyle = colour;
  ctx.lineWidth = m.lineW;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.lineTo(cx, bot);
  ctx.stroke();
  ctx.globalAlpha = 1;

  if (paintStart) {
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
    const r = m.diamondR;
    const hole = Math.max(1, r - m.ringW / 2);
    const cr = diamondCr(m);
    ctx.globalAlpha = alphaMul;
    roundedPolygon(ctx, diamondVerts(cx, y1, hole), cr * (hole / r));
    ctx.fillStyle = canvasPaper();
    ctx.fill();
    roundedPolygon(ctx, diamondVerts(cx, y1, r), cr);
    ctx.strokeStyle = colour;
    ctx.lineWidth = m.ringW;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  if (selected) {
    ctx.strokeStyle = selectedAccent;
    ctx.lineWidth = 2;
    if (paintStart) {
      ctx.beginPath();
      ctx.arc(cx, y0, m.dotR + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (paintEnd) {
      ctx.beginPath();
      ctx.arc(cx, y1, m.diamondR + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

/**
 * One mini-menu button left of the selected activity's end, in the activity colour:
 * play (start Doing) is a rounded triangle, pause (stop Doing) two rounded bars in the same box.
 */
export function paintMenuButton(
  ctx: CanvasRenderingContext2D,
  item: "play" | "pause",
  cx: number,
  yEnd: number,
  colour: string,
  metrics: DoingMetrics,
): PlayHit {
  const px = cx - metrics.dotR - 14;
  const shapes =
    item === "play"
      ? [{ pts: [{ x: px - 5, y: yEnd - 7 }, { x: px + 7, y: yEnd }, { x: px - 5, y: yEnd + 7 }], r: 7 }]
      : [px - 5, px + 3].map((left) => ({
          pts: [
            { x: left, y: yEnd - 7 },
            { x: left + 4, y: yEnd - 7 },
            { x: left + 4, y: yEnd + 7 },
            { x: left, y: yEnd + 7 },
          ],
          r: 2,
        }));
  ctx.fillStyle = colour;
  for (const shape of shapes) {
    roundedPolygon(ctx, shape.pts, shape.r * metrics.roundFrac);
    ctx.fill();
  }
  return { x: px, y: yEnd, r: 12 };
}

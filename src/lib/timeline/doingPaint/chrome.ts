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
    pauseArmed,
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
    ctx.fillStyle = pauseArmed ? colour : canvasPaper();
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

export function paintDoingPause(
  ctx: CanvasRenderingContext2D,
  cx: number,
  yEnd: number,
) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(cx - 4.5, yEnd - 5, 3, 10);
  ctx.fillRect(cx + 1.5, yEnd - 5, 3, 10);
}

/** Play control left of an endpoint (arm Doing on a set end). */
export function paintPlayControl(
  ctx: CanvasRenderingContext2D,
  cx: number,
  yEnd: number,
  colour: string,
  metrics: DoingMetrics,
): PlayHit {
  const px = cx - metrics.dotR - 14;
  const pts = [
    { x: px - 5, y: yEnd - 7 },
    { x: px + 7, y: yEnd },
    { x: px - 5, y: yEnd + 7 },
  ];
  ctx.fillStyle = colour;
  roundedPolygon(ctx, pts, 7 * metrics.roundFrac);
  ctx.fill();
  return { x: px, y: yEnd, r: 12 };
}
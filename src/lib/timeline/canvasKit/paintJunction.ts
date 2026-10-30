import type { JunctionColourSeg, JunctionNode } from "../junctionLayout";
import { drawRoundedRect } from "./draw";
import { canvasPaper } from "./font";
import { DOT_RADIUS, HALFTONE_STEP, RING_STROKE_W } from "./metrics";

/** Fill the clipped rim: one colour, or the first two colours top / bottom (never ⅓+ pies). */
function fillRim(ctx: CanvasRenderingContext2D, cx: number, cy: number, rOuter: number, segs: JunctionColourSeg[]) {
  if (segs.length === 1) {
    ctx.fillStyle = segs[0].colour;
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // Half/half only — multi-column joins use bridges.
  const top = segs[0]?.colour ?? "#888";
  const bot = segs[1]?.colour ?? top;
  ctx.fillStyle = top;
  ctx.fillRect(cx - rOuter, cy - rOuter, rOuter * 2, rOuter);
  ctx.fillStyle = bot;
  ctx.fillRect(cx - rOuter, cy, rOuter * 2, rOuter);
}

/** Light halftone dots over the rim, stronger near a half/half split. */
function paintRimHalftone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  s: number,
  split: boolean,
) {
  const step = HALFTONE_STEP * Math.max(1, s);
  // Dots are the surface colour (Paper, blueprint §5) at each dot's alpha.
  const n = Number.parseInt(canvasPaper().slice(1), 16);
  const rgb = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  for (let dx = -rOuter; dx <= rOuter; dx += step) {
    for (let dy = -rOuter; dy <= rOuter; dy += step) {
      const distSq = dx * dx + dy * dy;
      if (distSq > rOuter * rOuter || distSq < rInner * rInner) continue;
      const dist = Math.sqrt(distSq) / rOuter;
      const nearSplit = split ? 1 - Math.min(1, Math.abs(dy) / (rOuter * 0.55)) : 0.45;
      const alpha = (0.1 + 0.22 * nearSplit) * (1 - dist * 0.35);
      if (alpha < 0.04) continue;
      ctx.fillStyle = `rgba(${rgb},${alpha})`;
      ctx.beginPath();
      ctx.arc(cx + dx, cy + dy, 0.85 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Multi-colour hollow junction ring — same outer size as paintStationRing. */
export function paintJunctionNode(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  node: JunctionNode,
  scale = 1,
) {
  const segs = node.segments;
  if (segs.length === 0) return;

  const s = Math.max(0.5, scale);
  // Match paintStationRing: stroke path at DOT_RADIUS, width RING_STROKE_W.
  const rOuter = (DOT_RADIUS + RING_STROKE_W / 2) * s;
  const rInner = Math.max(2, (DOT_RADIUS - RING_STROKE_W / 2) * s);

  ctx.save();
  // Clip to annulus so wedges form a rim (not a tiny filled pie).
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
  ctx.arc(cx, cy, rInner, 0, Math.PI * 2, true);
  ctx.clip("evenodd");
  fillRim(ctx, cx, cy, rOuter, segs);
  paintRimHalftone(ctx, cx, cy, rOuter, rInner, s, segs.length === 2);
  ctx.restore();

  // Paper centre + thin inner hairline (joined-dot indicator look).
  ctx.beginPath();
  ctx.fillStyle = canvasPaper();
  ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
  ctx.fill();
  if (segs.length >= 2) {
    ctx.beginPath();
    ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
    ctx.strokeStyle = canvasPaper();
    ctx.lineWidth = Math.max(1, 1.25 * s);
    ctx.stroke();
  }
}

/** Horizontal ladder bridge with colour transition between column spines. */
export function paintJunctionBridge(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  cy: number,
  colour0: string,
  colour1: string,
) {
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  if (right - left < 4) return;
  const h = DOT_RADIUS * 0.95;
  const yTop = cy - h / 2;
  const cLeft = x0 <= x1 ? colour0 : colour1;
  const cRight = x0 <= x1 ? colour1 : colour0;

  ctx.fillStyle = canvasPaper();
  drawRoundedRect(ctx, left, yTop, right - left, h, h / 2);
  ctx.fill();

  const railGap = Math.max(2.5, h * 0.28);
  const yRail0 = cy - railGap / 2;
  const yRail1 = cy + railGap / 2;
  const grad = ctx.createLinearGradient(left, cy, right, cy);
  grad.addColorStop(0, cLeft);
  grad.addColorStop(0.45, cLeft);
  grad.addColorStop(0.55, cRight);
  grad.addColorStop(1, cRight);

  ctx.strokeStyle = grad;
  ctx.lineWidth = 2.25;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(left + DOT_RADIUS * 0.35, yRail0);
  ctx.lineTo(right - DOT_RADIUS * 0.35, yRail0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(left + DOT_RADIUS * 0.35, yRail1);
  ctx.lineTo(right - DOT_RADIUS * 0.35, yRail1);
  ctx.stroke();
}

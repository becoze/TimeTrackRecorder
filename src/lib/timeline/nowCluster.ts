// Home's now line and the now cluster's mark offset (V3.3 T45: one file, was a 3-file folder).
import { AXIS_WIDTH } from "./canvasKit/metrics";

export type NowMarkOffset = 0;

/**
 * The now line's pieces between `x0` and `x1`, broken around each Doing head on it (V3.2 T51 Q9):
 * `centres` are the heads' spines, each gap `halfGap` each side. Overlapping gaps merge.
 */
export function nowLineSegments(x0: number, x1: number, centres: number[], halfGap: number): [number, number][] {
  const gaps = centres.map((c) => [c - halfGap, c + halfGap] as const).sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let from = x0;
  for (const [a, b] of gaps) {
    if (a > from) out.push([from, Math.min(a, x1)]);
    from = Math.max(from, b);
    if (from >= x1) break;
  }
  if (from < x1) out.push([from, x1]);
  return out;
}

/** Red now-line + axis chevron. Home only. */
export function paintNowLine(
  ctx: CanvasRenderingContext2D,
  opts: { cssW: number; nowY: number; color: string; heads: number[]; halfGap: number },
) {
  const { cssW, nowY, color } = opts;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [a, b] of nowLineSegments(AXIS_WIDTH, cssW, opts.heads, opts.halfGap)) {
    ctx.moveTo(a, nowY);
    ctx.lineTo(b, nowY);
  }
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(AXIS_WIDTH - 6, nowY - 5);
  ctx.lineTo(AXIS_WIDTH + 2, nowY);
  ctx.lineTo(AXIS_WIDTH - 6, nowY + 5);
  ctx.closePath();
  ctx.fill();
}

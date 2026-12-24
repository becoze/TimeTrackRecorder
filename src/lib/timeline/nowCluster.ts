// Home's now line and the now cluster's mark offset (V3.3 T45: one file, was a 3-file folder).
import { AXIS_WIDTH } from "./canvasKit/metrics";
import { headReach } from "./doingPaint/geometry";
import type { ArrowHead } from "./doingPaint/types";

export type NowMarkOffset = 0;

export const NOW_LINE_WIDTH = 2;

/**
 * The room the now line leaves at a Doing head: it stops 3px short of all the head has within 2px
 * above or below the line. A straight head's gap is 10.5px each side (V3.2 T51 Q10); a turned one's
 * is wider where its tail lies along the line, with the same room at every angle (V3.4 T79 Q5).
 */
const HEAD_BAND_PX = 2;
const HEAD_CLEAR_PX = 3;

/** Where the now line breaks at `head`: from X, to X. */
export function nowLineGap(head: ArrowHead): [number, number] {
  const [left, right] = headReach(head, HEAD_BAND_PX);
  return [left - HEAD_CLEAR_PX, right + HEAD_CLEAR_PX];
}

/**
 * The now line's pieces between `x0` and `x1`, broken at each gap (a Doing head on it, V3.2 T51 Q9),
 * in any order. Overlapping gaps merge.
 */
export function nowLineSegments(x0: number, x1: number, gaps: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let from = x0;
  for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) {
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
  opts: { cssW: number; nowY: number; color: string; heads: ArrowHead[] },
) {
  const { cssW, nowY, color } = opts;
  ctx.strokeStyle = color;
  ctx.lineWidth = NOW_LINE_WIDTH;
  ctx.beginPath();
  for (const [a, b] of nowLineSegments(AXIS_WIDTH, cssW, opts.heads.map(nowLineGap))) {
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

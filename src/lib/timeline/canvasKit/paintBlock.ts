import { DOT_RADIUS, LINE_STROKE_W, SPINE_X } from "./metrics";
import { truncate } from "./draw";
import { canvasFont } from "./font";
import { paintStationRing } from "./paintStation";
import { strokeRailBetween, xAtY, type Pt } from "../linePath";

export type AoPaintColors = {
  select: string;
  text: string;
  muted: string;
};

export type PaintAoBlockOpts = {
  x: number;
  y0: number;
  y1: number;
  isDot: boolean;
  fill: string;
  topic: string;
  startLabel: string;
  endLabel: string;
  selected: boolean;
  /** Which station of the selected row wears the Red ring (V3.4 T65 Q2); null or absent = both. */
  selectedStation?: "start" | "end" | "dot" | null;
  ghost?: boolean;
  omitStartDisc?: boolean;
  omitEndDisc?: boolean;
  /** Stations drawn by a shape pass instead (an inset stop, a capsule; V3.4 T69): no Red ring here. */
  hideSelect?: { start: boolean; end: boolean };
  /** Span continues past this end (cross-midnight) — no disc, no selection ring. */
  openStart?: boolean;
  openEnd?: boolean;
  labelMaxW: number;
  c: AoPaintColors;
  /**
   * A turned Line's whole path, start station to end station, in paint coordinates (V3.4 T62).
   * The rail is its slice between y0 and y1, and each ring sits where the path is at its Y.
   * Absent: a straight rail at `x` (as before).
   */
  rail?: Pt[];
  /** A turned Line's label anchor, clear of its path (B5); absent = beside `x`'s spine. */
  labelSpineX?: number;
  /**
   * Home Doing chrome. When set (and not ghost / not Dot), replaces the Line
   * rail. Sandbox omits this so `doingPaint` is never imported there.
   */
  paintDoing?: (args: {
    cx: number;
    y0: number;
    y1: number;
    paintStart: boolean;
    paintEnd: boolean;
    alphaMul: number;
    rail?: Pt[];
  }) => void;
};

/** A Dot: its ring (unless a junction replaces it), the select ring, and its topic. */
function paintDotBlock(ctx: CanvasRenderingContext2D, opts: PaintAoBlockOpts, cx: number, alphaMul: number) {
  const { y0, fill, c } = opts;
  if (!opts.omitStartDisc) {
    paintStationRing(ctx, cx, y0, fill, alphaMul);
  }

  if (opts.selected && !opts.hideSelect?.start) {
    ctx.beginPath();
    ctx.strokeStyle = c.select;
    ctx.lineWidth = 2;
    ctx.arc(cx, y0, DOT_RADIUS + 3.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (!opts.ghost && opts.labelMaxW > 8) {
    ctx.fillStyle = c.text;
    ctx.font = canvasFont(13, 700);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(truncate(ctx, opts.topic, opts.labelMaxW), (opts.labelSpineX ?? cx) + DOT_RADIUS + 8, y0);
  }
}

/** A Line's rail, its end rings, and select rings on the ends that don't run past midnight. */
function paintLineRail(
  ctx: CanvasRenderingContext2D,
  opts: PaintAoBlockOpts,
  cx: number,
  alphaMul: number,
  paintStart: boolean,
  paintEnd: boolean,
) {
  const { y0, y1, fill, rail } = opts;
  const xAt = (y: number) => (rail ? xAtY(rail, y) : cx);
  ctx.globalAlpha = alphaMul;
  ctx.strokeStyle = fill;
  ctx.lineWidth = LINE_STROKE_W;
  ctx.lineCap = "butt";
  if (rail) {
    strokeRailBetween(ctx, rail, y0, y1);
  } else {
    ctx.beginPath();
    ctx.moveTo(cx, Math.min(y0, y1));
    ctx.lineTo(cx, Math.max(y0, y1));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  if (paintStart) {
    paintStationRing(ctx, xAt(y0), y0, fill, alphaMul);
  }
  if (paintEnd) {
    paintStationRing(ctx, xAt(y1), y1, fill, alphaMul);
  }

  if (opts.selected) {
    ctx.strokeStyle = opts.c.select;
    ctx.lineWidth = 2;
    const only = opts.selectedStation;
    const rings = [
      opts.openStart || only === "end" || opts.hideSelect?.start ? null : y0,
      opts.openEnd || only === "start" || opts.hideSelect?.end ? null : y1,
    ];
    for (const yy of rings) {
      if (yy == null) continue;
      ctx.beginPath();
      ctx.arc(xAt(yy), yy, DOT_RADIUS + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

/** A Line's topic (from 18 px tall) and its time range (from 34 px tall); never on a ghost. */
function paintLineLabels(ctx: CanvasRenderingContext2D, opts: PaintAoBlockOpts, cx: number, top: number, h: number) {
  if (opts.ghost) return;
  const { labelMaxW, c } = opts;
  const labelX = (opts.labelSpineX ?? cx) + DOT_RADIUS + 8;
  if (h >= 18 && labelMaxW > 8) {
    ctx.fillStyle = c.text;
    ctx.font = canvasFont(13, 700);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      truncate(ctx, opts.topic, labelMaxW),
      labelX,
      top + Math.min(14, h / 2),
    );
  }
  if (h >= 34 && labelMaxW > 40) {
    ctx.fillStyle = c.muted;
    ctx.font = canvasFont(11);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const range = `${opts.startLabel.slice(0, 5)} – ${opts.endLabel.slice(0, 5)}`;
    ctx.fillText(range, labelX, top + Math.min(28, h / 2 + 14));
  }
}

/** How strong a ghost paints: a block being placed, a Line being drawn. */
export const GHOST_ALPHA = 0.55;

export function paintAoBlock(
  ctx: CanvasRenderingContext2D,
  opts: PaintAoBlockOpts,
) {
  const { x, y0, y1, ghost, paintDoing } = opts;
  const alphaMul = ghost ? GHOST_ALPHA : 1;
  const cx = x + SPINE_X;

  if (opts.isDot) {
    paintDotBlock(ctx, opts, cx, alphaMul);
    return;
  }

  const top = Math.min(y0, y1);
  const h = Math.max(6, Math.max(y0, y1) - top);
  const paintStart = !opts.omitStartDisc && !opts.openStart;
  const paintEnd = !opts.omitEndDisc && !opts.openEnd;

  if (paintDoing && !ghost) {
    paintDoing({ cx, y0, y1, paintStart, paintEnd, alphaMul, ...(opts.rail ? { rail: opts.rail } : {}) });
  } else {
    paintLineRail(ctx, opts, cx, alphaMul, paintStart, paintEnd);
  }
  paintLineLabels(ctx, opts, cx, top, h);
}

import { DOT_RADIUS, LINE_STROKE_W, SPINE_X } from "./metrics";
import { paintStationRing } from "./paintStation";
import { strokeRailBetween, xAtY, type Pt } from "../linePath";

export type PaintAoBlockOpts = {
  x: number;
  y0: number;
  y1: number;
  isDot: boolean;
  fill: string;
  selectionColour: string;
  selected: boolean;
  /** Which station of the selected row wears the Red ring (V3.4 T65 Q2); null or absent = both. */
  selectedStation?: "start" | "end" | "dot" | null;
  omitStartDisc?: boolean;
  omitEndDisc?: boolean;
  /** Stations drawn by a shape pass instead (an inset stop, a capsule; V3.4 T69): no Red ring here. */
  hideSelect?: { start: boolean; end: boolean };
  /** Span continues past this end (cross-midnight) — no disc, no selection ring. */
  openStart?: boolean;
  openEnd?: boolean;
  /**
   * A turned Line's whole path, start station to end station, in paint coordinates (V3.4 T62).
   * The rail is its slice between y0 and y1, and each ring sits where the path is at its Y.
   * Absent: a straight rail at `x` (as before).
   */
  rail?: Pt[];
  /**
   * Home Doing chrome. When set (and not a Dot), replaces the Line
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

/** A Dot's station ring and selection ring. Labels are drawn after all stations. */
function paintDotBlock(ctx: CanvasRenderingContext2D, opts: PaintAoBlockOpts, cx: number, alphaMul: number) {
  const { y0, fill } = opts;
  if (!opts.omitStartDisc) {
    paintStationRing(ctx, cx, y0, fill, alphaMul);
  }

  if (opts.selected && !opts.hideSelect?.start) {
    ctx.beginPath();
    ctx.strokeStyle = opts.selectionColour;
    ctx.lineWidth = 2;
    ctx.arc(cx, y0, DOT_RADIUS + 3.5, 0, Math.PI * 2);
    ctx.stroke();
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
    ctx.strokeStyle = opts.selectionColour;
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

/** How strong a ghost paints: a Line being drawn (its outlines; its rings' fills stay solid, V3.4 T78). */
export const GHOST_ALPHA = 0.55;

export function paintAoBlock(
  ctx: CanvasRenderingContext2D,
  opts: PaintAoBlockOpts,
) {
  const { x, y0, y1, paintDoing } = opts;
  const alphaMul = 1; // the Doing and plan paint's strength input; a ghost no longer paints here (V3.4 T78 Q5)
  const cx = x + SPINE_X;

  if (opts.isDot) {
    paintDotBlock(ctx, opts, cx, alphaMul);
    return;
  }

  const paintStart = !opts.omitStartDisc && !opts.openStart;
  const paintEnd = !opts.omitEndDisc && !opts.openEnd;

  if (paintDoing) {
    paintDoing({ cx, y0, y1, paintStart, paintEnd, alphaMul, ...(opts.rail ? { rail: opts.rail } : {}) });
  } else {
    paintLineRail(ctx, opts, cx, alphaMul, paintStart, paintEnd);
  }
}

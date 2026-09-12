import { DOT_RADIUS, LINE_STROKE_W, SPINE_X } from "./metrics";
import { truncate } from "./draw";
import { paintStationRing } from "./paintStation";

export type AoPaintColors = {
  accent: string;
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
  ghost?: boolean;
  omitStartDisc?: boolean;
  omitEndDisc?: boolean;
  /** Span continues past this end (cross-midnight) — no disc, no selection ring. */
  openStart?: boolean;
  openEnd?: boolean;
  labelMaxW: number;
  c: AoPaintColors;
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
  }) => void;
};

export function paintAoBlock(
  ctx: CanvasRenderingContext2D,
  opts: PaintAoBlockOpts,
) {
  const {
    x,
    y0,
    y1,
    isDot,
    fill,
    topic,
    startLabel,
    endLabel,
    selected,
    ghost,
    omitStartDisc,
    omitEndDisc,
    openStart,
    openEnd,
    labelMaxW,
    c,
    paintDoing,
  } = opts;
  const alphaMul = ghost ? 0.55 : 1;
  const cx = x + SPINE_X;

  if (isDot) {
    if (!omitStartDisc) {
      paintStationRing(ctx, cx, y0, fill, alphaMul);
    }

    if (selected) {
      ctx.beginPath();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2;
      ctx.arc(cx, y0, DOT_RADIUS + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (!ghost && labelMaxW > 8) {
      ctx.fillStyle = c.text;
      ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(truncate(ctx, topic, labelMaxW), cx + DOT_RADIUS + 8, y0);
    }
    return;
  }

  const top = Math.min(y0, y1);
  const bot = Math.max(y0, y1);
  const h = Math.max(6, bot - top);
  const paintStart = !omitStartDisc && !openStart;
  const paintEnd = !omitEndDisc && !openEnd;

  if (paintDoing && !ghost) {
    paintDoing({ cx, y0, y1, paintStart, paintEnd, alphaMul });
  } else {
    ctx.globalAlpha = alphaMul;
    ctx.strokeStyle = fill;
    ctx.lineWidth = LINE_STROKE_W;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx, bot);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (paintStart) {
      paintStationRing(ctx, cx, y0, fill, alphaMul);
    }
    if (paintEnd) {
      paintStationRing(ctx, cx, y1, fill, alphaMul);
    }

    if (selected) {
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2;
      const rings = [openStart ? null : y0, openEnd ? null : y1];
      for (const yy of rings) {
        if (yy == null) continue;
        ctx.beginPath();
        ctx.arc(cx, yy, DOT_RADIUS + 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  const labelX = cx + DOT_RADIUS + 8;
  if (!ghost && h >= 18 && labelMaxW > 8) {
    ctx.fillStyle = c.text;
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      truncate(ctx, topic, labelMaxW),
      labelX,
      top + Math.min(14, h / 2),
    );
  }
  if (!ghost && h >= 34 && labelMaxW > 40) {
    ctx.fillStyle = c.muted;
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const range = `${startLabel.slice(0, 5)} – ${endLabel.slice(0, 5)}`;
    ctx.fillText(range, labelX, top + Math.min(28, h / 2 + 14));
  }
}

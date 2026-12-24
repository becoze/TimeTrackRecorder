import type { CanvasColours } from "../timeline/canvasKit/colours";
import { traceHead } from "../timeline/doingPaint/geometry";
import { MINUTES_PER_DAY } from "../timeline/timeMath";
import { railLevels, type ActivityRail, type RailBox, type RailStop, type railSpacing } from "./activityRail";

interface RailView {
  boxes: RailBox[];
  bottom: number;
  spacing: ReturnType<typeof railSpacing>;
  colours: Pick<CanvasColours, "surface" | "muted">;
  hovered: number | null;
  muted: (id: number) => boolean;
}

function bend(ctx: CanvasRenderingContext2D, x: number, y: number, to: number, end: number) {
  const reach = (end - y) * 0.52;
  ctx.bezierCurveTo(x, y + reach, to, end - reach, to, end);
}

function faint(view: RailView, id: number) {
  return view.hovered == null ? view.muted(id) : view.hovered !== id;
}

function dotted(ctx: CanvasRenderingContext2D, view: RailView, x: number, y: number, to: number, end: number) {
  ctx.globalAlpha = view.hovered == null ? 0.65 : 0.2;
  ctx.strokeStyle = view.colours.muted;
  ctx.lineWidth = 2;
  ctx.setLineDash([0.25, 5]);
  ctx.beginPath();
  ctx.moveTo(x, y + 7);
  bend(ctx, x, y + 7, to, end);
  ctx.stroke();
  ctx.setLineDash([]);
}

// Divide each half left to right, so mirroring a fork mirrors the colours too.
// A start-only or end-only junction uses the same colours on both halves.
function ring(ctx: CanvasRenderingContext2D, s: RailStop, x: number, y: number, view: RailView) {
  const { colours, spacing } = view;
  const members = [...s.upper, ...s.dots, ...s.lower];
  const joint = members.length > 1;
  const compact = spacing.step <= 11;
  const standard = compact ? 3.25 : 4.2;
  const extra = s.dots.length ? 0.5 : 0;
  const radius = Math.min(spacing.step * 0.43, standard + (joint ? -0.25 : extra));
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  const opacity = ctx.globalAlpha;
  ctx.globalAlpha = 1;
  ctx.fillStyle = colours.surface;
  ctx.fill();
  ctx.globalAlpha = opacity;
  ctx.lineCap = "butt";
  ctx.lineWidth = (compact ? 2 : 2.5) - (joint ? 0.5 : 0);
  const half = (rows: RailStop["upper"], sign: number) => {
    const part = sign * Math.PI / rows.length;
    rows.forEach((member, i) => {
      ctx.beginPath();
      ctx.arc(x, y, radius, Math.PI + part * i, Math.PI + part * (i + 1), sign < 0);
      ctx.strokeStyle = member.colour || colours.muted;
      ctx.stroke();
    });
  };
  if (joint) {
    half(s.upper.length ? s.upper : members, 1);
    half(s.lower.length ? [...s.lower, ...s.dots] : members, -1);
  } else {
    ctx.strokeStyle = members[0].colour || colours.muted;
    ctx.stroke();
  }
}

function line(ctx: CanvasRenderingContext2D, a: number, y: number, x: number, mid: number, b: number, end: number, compact: boolean) {
  const turn = compact ? 12 : 16;
  const top = a === x ? y : y + Math.min(turn, mid - y - 4);
  const bottom = b === x ? end : end - Math.min(turn, end - mid - 4);
  ctx.beginPath();
  ctx.moveTo(a, y);
  if (a !== x) bend(ctx, a, y, x, top);
  ctx.lineTo(x, bottom);
  if (b !== x) bend(ctx, x, bottom, b, end);
  ctx.stroke();

  // Keep the emphasis on the straight part, clear of the station rings.
  const half = Math.max(1, Math.min(9, mid - top, bottom - mid));
  ctx.lineWidth = compact ? 5 : 7;
  ctx.beginPath();
  ctx.moveTo(x, mid - half);
  ctx.lineTo(x, mid + half);
  ctx.stroke();
}

function station(ctx: CanvasRenderingContext2D, s: RailStop, cx: number, cy: number, view: RailView) {
  const members = [...s.upper, ...s.dots, ...s.lower];
  const { colours, spacing } = view;
  ctx.globalAlpha = members.every(m => faint(view, m.id)) ? 0.19 : 1;
  const member = s.upper[0];
  if (members.length === 1 && member?.row.kind === "doing") {
    ctx.beginPath();
    traceHead(ctx, { cx, cy, half: spacing.step <= 11 ? 5 : 7, turn: 0 });
    ctx.fillStyle = member.colour || colours.muted;
    ctx.fill();
  } else ring(ctx, s, cx, cy, view);
}

export function paintActivityRail(ctx: CanvasRenderingContext2D, rail: ActivityRail, view: RailView) {
  const { spacing, boxes, bottom, colours, hovered } = view;
  const compact = spacing.step <= 11;
  const x = (lane: number) => spacing.origin + lane * spacing.step;
  const levels = railLevels(rail, boxes, bottom);
  const mids = new Map(rail.routes.map((r, i) => [r.id, boxes[i].top + boxes[i].height / 2]));
  const y = (s: RailStop) => !s.lower.length && !s.upper.length ? mids.get(s.dots[0].id)! : levels.get(s.minute)!;
  ctx.save();
  ctx.lineCap = "round";
  rail.routes.forEach(({ gap }) => {
    if (!gap) return;
    const { a, b } = gap;
    dotted(ctx, view, x(a.lane), y(a), x(b?.lane ?? a.lane), b ? y(b) - 6 : bottom);
  });
  for (const r of rail.routes) {
    if (r.from === r.to) continue;
    ctx.globalAlpha = faint(view, r.id) ? 0.19 : 1;
    ctx.strokeStyle = r.colour || colours.muted;
    ctx.lineWidth = (compact ? 2.25 : 3) * (r.id === hovered ? 1.5 : 1);
    line(ctx, x(r.from.lane), y(r.from), x(r.lane), mids.get(r.id)!, x(r.to.lane), y(r.to), compact);
  }
  for (const s of rail.stops) {
    if (s.minute < 0 || s.minute > MINUTES_PER_DAY) continue;
    station(ctx, s, x(s.lane), y(s), view);
  }
  ctx.restore();
}

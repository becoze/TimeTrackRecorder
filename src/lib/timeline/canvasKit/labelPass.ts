// Labels on the canvas (V3.4 T69): drawn after the stations, so no Line or station covers one. A label
// starts 16px right of the Lines in its column at its height (Q10); in one column labels go in start
// order, a label that would overlap the one above sitting 4px below it with a dot in its Line's colour
// (Q50, Q51); a topic too long for its room wraps to two rows when they hold it, else it is cut with
// "…" (Q56). Open (hovered or selected), a label shows its topic whole, its times and its duration
// over a Paper halo, growing from its closed size (Q56, Q58). Opening, a row the closed label already
// shows whole stays as it is; only the rows it adds or changes fade in, and no halo lies over any
// text (T69 check, video 4).
import { canvasFont, canvasPaper } from "./font";
import { truncate } from "./draw";

/** A label's rows: the topic, then for a Line its times; open, its duration too. */
export interface LabelRow {
  text: string;
  bold: boolean;
}

/** "1 Hr. 30 Min.", zero parts left out (Q55). */
export function durationText(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total - h * 60;
  return [h ? `${h} Hr.` : "", m || !h ? `${m} Min.` : ""].filter(Boolean).join(" ");
}

/** The px between rows, and a row's half height. */
export const ROW_PX = 14;
const HALF_ROW = 8;

/** A label's height from its first row's middle: rows less one, and a row's half height each side. */
export function labelHeight(rows: number): number {
  return 2 * HALF_ROW + ROW_PX * (rows - 1);
}

/** One label to place: where it would sit and what keeps its order. */
export interface LabelSlot {
  id: number;
  col: number;
  /** Start order, then slot (left first) when they start together. */
  start: number;
  slot: number;
  /** Its first row's middle, at its own height. */
  y: number;
  rows: number;
}

/** Each label's first-row middle after stacking, and whether it moved down (Q50). */
export function stackLabels(slots: LabelSlot[]): Map<number, { y: number; stacked: boolean }> {
  const out = new Map<number, { y: number; stacked: boolean }>();
  const bottom = new Map<number, number>();
  const order = [...slots].sort((a, b) => a.col - b.col || a.start - b.start || a.slot - b.slot);
  for (const s of order) {
    const above = bottom.get(s.col);
    const top = s.y - HALF_ROW;
    const stacked = above != null && top < above + 4;
    const y = stacked ? above + 4 + HALF_ROW : s.y;
    out.set(s.id, { y, stacked });
    bottom.set(s.col, y - HALF_ROW + labelHeight(s.rows));
  }
  return out;
}

/**
 * The topic on two rows within `w` (Q56): as many words as fit on the first, the rest on the second;
 * null when two rows don't hold it.
 */
export function twoRows(topic: string, w: number, measure: (text: string) => number): [string, string] | null {
  const words = topic.split(" ");
  let first = "";
  while (words.length > 1) {
    const next = first ? `${first} ${words[0]}` : words[0];
    if (measure(next) > w) break;
    first = next;
    words.shift();
  }
  const rest = words.join(" ");
  return first && measure(rest) <= w ? [first, rest] : null;
}

/** One label as painted. */
export interface LabelPaint {
  x: number;
  y: number;
  /** Room to its right before the next Line, px. */
  room: number;
  rows: LabelRow[];
  /** All its rows, the topic whole: what it shows open. */
  full: LabelRow[];
  /** 0 closed … 1 open. */
  open: number;
  /** Its Line's colour, for the dot of a stacked label. */
  dot: string | null;
  colours: { text: string; muted: string };
  /** The whole label's strength, a row entering or leaving (V3.4 T70); absent: 1. */
  alpha?: number;
}

const fontOf = (r: LabelRow) => canvasFont(r.bold ? 13 : 11, r.bold ? 700 : 400);

function widthOf(ctx: CanvasRenderingContext2D, rows: LabelRow[]): number {
  return Math.max(...rows.map((r) => {
    ctx.font = fontOf(r);
    return ctx.measureText(r.text).width;
  }));
}

/** Rows' text at the label's rows, each at its own alpha (none drawn at 0), cut to `cut` when given. */
function drawRows(ctx: CanvasRenderingContext2D, p: LabelPaint, rows: LabelRow[], x: number, alphaOf: (i: number) => number, cut: number | null) {
  const base = p.alpha ?? 1;
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  rows.forEach((r, i) => {
    const alpha = alphaOf(i);
    if (alpha <= 0) return;
    ctx.globalAlpha = base * alpha;
    ctx.font = fontOf(r);
    ctx.fillStyle = r.bold ? p.colours.text : p.colours.muted;
    ctx.fillText(cut == null ? r.text : truncate(ctx, r.text, cut), x, p.y + i * ROW_PX);
  });
  ctx.restore();
}

/** The open rows' Paper halo, all of it before any text, so it never lies over a row. */
function drawHalos(ctx: CanvasRenderingContext2D, p: LabelPaint, x: number) {
  ctx.save();
  ctx.globalAlpha = (p.alpha ?? 1) * p.open;
  ctx.strokeStyle = canvasPaper();
  ctx.lineWidth = 6 * p.open;
  ctx.lineJoin = "round";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  p.full.forEach((r, i) => {
    ctx.font = fontOf(r);
    ctx.strokeText(r.text, x, p.y + i * ROW_PX);
  });
  ctx.restore();
}

/** Each closed row the open label shows the same and whole: it stays put while the label opens. */
function keptRows(ctx: CanvasRenderingContext2D, p: LabelPaint, room: number): boolean[] {
  return p.rows.map((r, i) => {
    const o = p.full[i];
    if (!o || o.text !== r.text || o.bold !== r.bold) return false;
    ctx.font = fontOf(r);
    return ctx.measureText(r.text).width <= room;
  });
}

/**
 * A label: its dot when stacked; its rows, cut to its room. Open, it grows from the closed label's size:
 * the halo first, the rows it changes fading out, then the open rows, the kept ones at full ink and
 * the others fading in.
 */
export function paintLabel(ctx: CanvasRenderingContext2D, p: LabelPaint) {
  let x = p.x;
  if (p.dot) {
    ctx.fillStyle = p.dot;
    ctx.beginPath();
    ctx.arc(x + 3, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
    x += 10;
  }
  const room = Math.max(0, p.room - (p.dot ? 10 : 0));
  if (p.open <= 0) {
    if (room > 8) drawRows(ctx, p, p.rows, x, () => 1, room);
    return;
  }
  const kept = keptRows(ctx, p, room);
  const w0 = Math.min(widthOf(ctx, p.rows), room);
  const w1 = Math.max(widthOf(ctx, p.full), w0);
  const h0 = labelHeight(p.rows.length);
  const h1 = labelHeight(p.full.length);
  const box = { x0: x - 4, y0: p.y - HALF_ROW - 4, x1: x + 4 + w0 + (w1 - w0) * p.open, y1: p.y - HALF_ROW + 4 + h0 + (h1 - h0) * p.open };
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
  ctx.clip();
  drawHalos(ctx, p, x);
  if (room > 8) drawRows(ctx, p, p.rows, x, (i) => (kept[i] ? 0 : 1 - p.open), room);
  drawRows(ctx, p, p.full, x, (i) => (kept[i] ? 1 : p.open), null);
  ctx.restore();
}

import { JUNCTION_EPS } from "../junctionLayout";
import { distanceToPath, xAtY } from "../linePath";
import { DOT_RADIUS } from "./metrics";
import type { HitResult, HitSpan, KitHitZone } from "./types";

export function hitTestSpans(
  contentX: number,
  contentY: number,
  spans: HitSpan[],
  opts: {
    showExpand: (id: number) => boolean;
  },
): HitResult | null {
  const junction = hitTestJunction(contentX, contentY, spans);
  if (junction) return junction;

  for (let i = spans.length - 1; i >= 0; i--) {
    const hit = hitTestOneSpan(contentX, contentY, spans[i], opts.showExpand);
    if (hit) return hit;
  }
  return null;
}

/** Where a span is at `y`: on its path when turned (V3.4 T62), else on its spine. */
function xOn(span: HitSpan, y: number): number {
  return span.rail ? xAtY(span.rail, y) : span.spineX;
}

/** Left edge of the label right of the spine. */
function labelLeft(span: HitSpan): number {
  return (span.labelSpineX ?? span.spineX) + DOT_RADIUS + 8;
}

/** Approximate label width from the topic length. */
function labelWidth(span: HitSpan): number {
  return Math.max(28, Math.min(220, span.topic.length * 7.2));
}

/** Within ±10 px of the spine and ±5 px of an expand handle's centre `hy`. */
function nearHandle(contentX: number, contentY: number, cx: number, hy: number): boolean {
  return contentX >= cx - 10 && contentX <= cx + 10 && contentY >= hy - 5 && contentY <= hy + 5;
}

/** A Dot: its disc, its label, or (when shown) the expand handles above and below. */
function hitTestDot(
  contentX: number,
  contentY: number,
  span: HitSpan,
  showExpand: (id: number) => boolean,
): HitResult | null {
  const { id, spineX: cx, y0 } = span;
  const labelX = labelLeft(span);
  const dx = contentX - cx;
  const dy = contentY - y0;
  const bodyR = DOT_RADIUS + 6;
  if (dx * dx + dy * dy <= bodyR * bodyR) return { id, zone: "dot" };
  if (contentX >= labelX && contentX <= labelX + labelWidth(span) && Math.abs(contentY - y0) <= 12) {
    return { id, zone: "dot" };
  }
  if (!showExpand(id)) return null;
  if (nearHandle(contentX, contentY, cx, y0 - DOT_RADIUS - 12)) return { id, zone: "expand-start" };
  if (nearHandle(contentX, contentY, cx, y0 + DOT_RADIUS + 12)) return { id, zone: "expand-end" };
  return null;
}

/**
 * A Line's spine band, from just above its top disc to just below its bottom one. A turned Line's
 * band follows its path at the same width, measured square to the path (V3.4 T62 Q32).
 */
function inLineSpine(contentX: number, contentY: number, span: HitSpan): boolean {
  const spineHitW = DOT_RADIUS + 10;
  const inY = contentY >= span.bodyTop - DOT_RADIUS - 2 && contentY <= span.bodyBot + DOT_RADIUS + 2;
  if (span.rail) return inY && distanceToPath(span.rail, { x: contentX, y: contentY }) <= spineHitW;
  return (
    contentX >= span.spineX - spineHitW &&
    contentX <= span.spineX + spineHitW &&
    contentY >= span.bodyTop - DOT_RADIUS - 2 &&
    contentY <= span.bodyBot + DOT_RADIUS + 2
  );
}

/** A Line's label: right of the spine, from its top down at most 40 px. */
function inLineLabel(contentX: number, contentY: number, span: HitSpan): boolean {
  const labelX = labelLeft(span);
  const h = Math.max(6, span.bodyBot - span.bodyTop);
  return (
    contentX >= labelX &&
    contentX <= labelX + labelWidth(span) &&
    contentY >= span.bodyTop - 2 &&
    contentY <= span.bodyTop + Math.min(h + 2, 40)
  );
}

/** A Line: start disc, end disc, then the body (spine or label). */
function hitTestLine(contentX: number, contentY: number, span: HitSpan): HitResult | null {
  const { id, y0, y1, endHitR } = span;
  if (!inLineSpine(contentX, contentY, span) && !inLineLabel(contentX, contentY, span)) return null;

  const startHitR = DOT_RADIUS + 6;
  const x0 = xOn(span, y0);
  const x1 = xOn(span, y1);
  const dStart = (contentX - x0) * (contentX - x0) + (contentY - y0) * (contentY - y0);
  if (dStart <= startHitR * startHitR) return { id, zone: "endpoint-start" };
  const dEnd = (contentX - x1) * (contentX - x1) + (contentY - y1) * (contentY - y1);
  if (dEnd <= endHitR * endHitR) return { id, zone: "endpoint-end" };
  return { id, zone: "body" };
}

function hitTestOneSpan(
  contentX: number,
  contentY: number,
  span: HitSpan,
  showExpand: (id: number) => boolean,
): HitResult | null {
  return span.isDot
    ? hitTestDot(contentX, contentY, span, showExpand)
    : hitTestLine(contentX, contentY, span);
}

type Touch = {
  id: number;
  minutes: number;
  y: number;
  cx: number;
  role: "start" | "end" | "dot";
  hitR: number;
};

const ZONE_OF: Record<Touch["role"], KitHitZone> = {
  end: "endpoint-end",
  dot: "dot",
  start: "endpoint-start",
};

/** Each span's endpoints: a Dot is one touch; a Line has a start and an end. */
function touchesOf(spans: HitSpan[]): Touch[] {
  const touches: Touch[] = [];
  for (const span of spans) {
    const role = span.isDot ? "dot" : "start";
    touches.push({ id: span.id, minutes: span.startMinutes, y: span.y0, cx: xOn(span, span.y0), role, hitR: DOT_RADIUS + 6 });
    if (!span.isDot) {
      touches.push({ id: span.id, minutes: span.endMinutes, y: span.y1, cx: xOn(span, span.y1), role: "end", hitR: span.endHitR });
    }
  }
  return touches;
}

/** Two AOs' touches at one minute on different spines, with the pointer on the bridge between them. */
function onBridge(contentX: number, contentY: number, a: Touch, b: Touch): boolean {
  if (a.id === b.id) return false;
  if (Math.abs(a.minutes - b.minutes) >= JUNCTION_EPS) return false;
  if (Math.abs(a.cx - b.cx) < 2) return false;
  const y = (a.y + b.y) / 2;
  const hitR = DOT_RADIUS + 6;
  return (
    contentY >= y - hitR &&
    contentY <= y + hitR &&
    contentX >= Math.min(a.cx, b.cx) &&
    contentX <= Math.max(a.cx, b.cx)
  );
}

/** Every pair of touches whose bridge the pointer is on. */
function bridgeTouches(contentX: number, contentY: number, touches: Touch[]): Touch[] {
  const near: Touch[] = [];
  for (let i = 0; i < touches.length; i++) {
    for (let j = i + 1; j < touches.length; j++) {
      if (onBridge(contentX, contentY, touches[i], touches[j])) near.push(touches[i], touches[j]);
    }
  }
  return near;
}

/** Above the join's centre prefer the ending AO, below it the starting one. */
function pickJunctionTouch(group: Touch[], contentY: number): HitResult {
  const cy = group.reduce((s, t) => s + t.y, 0) / group.length;
  const preferEnd = contentY < cy;
  const ending = group.find((t) => t.role === "end");
  const starting = group.find((t) => t.role === "start" || t.role === "dot");
  if (preferEnd && ending) return { id: ending.id, zone: "endpoint-end" };
  if (!preferEnd && starting) return { id: starting.id, zone: ZONE_OF[starting.role] };
  const pick = (preferEnd ? ending : starting) ?? group[0];
  return { id: pick.id, zone: ZONE_OF[pick.role] };
}

function hitTestJunction(
  contentX: number,
  contentY: number,
  spans: HitSpan[],
): HitResult | null {
  const touches = touchesOf(spans);
  const near = touches.filter((t) => {
    const dx = contentX - t.cx;
    const dy = contentY - t.y;
    return dx * dx + dy * dy <= t.hitR * t.hitR;
  });
  if (near.length < 2) near.push(...bridgeTouches(contentX, contentY, touches));
  if (near.length < 2) return null;

  near.sort((a, b) => {
    const da = (contentX - a.cx) ** 2 + (contentY - a.y) ** 2;
    const db = (contentX - b.cx) ** 2 + (contentY - b.y) ** 2;
    return da - db;
  });

  const minutes = near[0].minutes;
  const group = near.filter((t) => Math.abs(t.minutes - minutes) < JUNCTION_EPS);
  if (new Set(group.map((t) => t.id)).size < 2) return null;
  return pickJunctionTouch(group, contentY);
}

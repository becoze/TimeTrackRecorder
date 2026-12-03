import { JUNCTION_EPS } from "../junctionLayout";
import { distanceToPath, xAtY } from "../linePath";
import { DOT_RADIUS } from "./metrics";
import { STACK_STEP } from "./stationLooks";
import type { HitResult, HitSpan, KitHitZone } from "./types";

export function hitTestSpans(
  contentX: number,
  contentY: number,
  spans: HitSpan[],
  opts: {
    showExpand: (id: number) => boolean;
    /** The selected activity: on a junction, its own station wins (V3.4 T65 Q3). */
    selectedId?: number | null;
  },
): HitResult | null {
  const junction = hitTestJunction(contentX, contentY, spans, opts.selectedId ?? null);
  if (junction) return junction;

  // Every span the press reaches, then the best: a station before a Line, a Line before its label;
  // the nearest within a kind; on a tie, the one painted on top (V3.4 T69 Q12, Q25).
  let best: { hit: HitResult; rank: number; d: number } | null = null;
  for (let i = spans.length - 1; i >= 0; i--) {
    const hit = hitTestOneSpan(contentX, contentY, spans[i], opts.showExpand);
    if (!hit) continue;
    const { rank, d } = reach(contentX, contentY, spans[i], hit.zone);
    if (!best || rank < best.rank || (rank === best.rank && d < best.d - 0.01)) best = { hit, rank, d };
  }
  return best?.hit ?? null;
}

/** How a hit ranks: 0 a station or handle (by its distance), 1 a Line (by its distance), 2 a label. */
function reach(contentX: number, contentY: number, span: HitSpan, zone: KitHitZone): { rank: number; d: number } {
  const p = { x: contentX, y: contentY };
  const from = (x: number, y: number) => Math.hypot(contentX - x, contentY - y);
  if (zone === "endpoint-start") return { rank: 0, d: from(xOn(span, span.y0), span.y0) };
  if (zone === "endpoint-end") return { rank: 0, d: from(xOn(span, span.y1), span.y1) };
  if (zone === "expand-start" || zone === "expand-end") return { rank: 0, d: 0 };
  if (zone === "dot") {
    const d = from(span.spineX, span.y0);
    return d <= DOT_RADIUS + 6 ? { rank: 0, d } : { rank: 2, d: 0 };
  }
  const d = span.rail ? distanceToPath(span.rail, p) : Math.abs(contentX - span.spineX);
  return d <= DOT_RADIUS + 10 ? { rank: 1, d } : { rank: 2, d: 0 };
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

const ENDING: Record<Touch["role"], number> = { end: 2, dot: 1, start: 0 };

/**
 * A press on stations sharing one slot at one minute (V3.4 T65 Q109): the one drawn nearest the
 * pointer's height, as a capsule stacks them (the ending one on top) and a ring splits them (the
 * ending half on top). Dead centre: the already-selected activity's station, else the later start
 * (Q3). Stations in other slots or columns are each their own (Q71).
 */
function pickJunctionTouch(group: Touch[], selectedId: number | null, contentY: number): HitResult {
  const stacked = [...group].sort((a, b) => ENDING[b.role] - ENDING[a.role]);
  const dy = contentY - group[0].y;
  let pick: Touch | undefined;
  if (Math.abs(dy) >= 0.5) {
    const at = (i: number) => (i - (stacked.length - 1) / 2) * STACK_STEP;
    pick = stacked.reduce((best, t, i) => (Math.abs(dy - at(i)) < Math.abs(dy - at(stacked.indexOf(best))) ? t : best), stacked[0]);
  }
  pick ??= group.find((t) => t.id === selectedId) ?? group.find((t) => t.role === "start" || t.role === "dot") ?? group[0];
  return { id: pick.id, zone: ZONE_OF[pick.role] };
}

function hitTestJunction(
  contentX: number,
  contentY: number,
  spans: HitSpan[],
  selectedId: number | null,
): HitResult | null {
  const touches = touchesOf(spans);
  const near = touches.filter((t) => {
    const dx = contentX - t.cx;
    const dy = contentY - t.y;
    return dx * dx + dy * dy <= t.hitR * t.hitR;
  });
  if (near.length < 2) return null;

  near.sort((a, b) => {
    const da = (contentX - a.cx) ** 2 + (contentY - a.y) ** 2;
    const db = (contentX - b.cx) ** 2 + (contentY - b.y) ** 2;
    return da - db;
  });

  const { minutes, cx } = near[0];
  const group = near.filter((t) => Math.abs(t.minutes - minutes) < JUNCTION_EPS && Math.abs(t.cx - cx) < 2);
  if (new Set(group.map((t) => t.id)).size < 2) return null;
  return pickJunctionTouch(group, selectedId, contentY);
}

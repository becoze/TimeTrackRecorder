// Home's Doing charges for one frame (V3.3 T41, moved from TimelineCanvas).
import type { ActivityObject } from "../../models/types";
import { isDoingEnd } from "../doing";
import { hasDoingCharge, paintDoingCharge } from "./charge";
import type { DoingMetrics, PathPoint } from "./types";

/** A stored Line whose span contains now: its charge is "planted" up to now. */
export function lineContainsNow(ao: ActivityObject, now = Date.now()): boolean {
  if (ao.deleted_at || isDoingEnd(ao.end_at)) return false;
  const start = Date.parse(ao.start_at);
  const end = Date.parse(ao.end_at);
  return end > start && start <= now && now < end;
}

/** True while some candidate paints a charge, so the canvas keeps drawing every frame. */
export function chargeLive(candidates: ActivityObject[]): boolean {
  return candidates.some((a) => isDoingEnd(a.end_at) || hasDoingCharge(a.id) || lineContainsNow(a));
}

export interface ChargeFrame {
  ctx: CanvasRenderingContext2D;
  /** Every Doing, today's Lines and any charge still draining, in store order. */
  candidates: ActivityObject[];
  liveSpan: (ao: ActivityObject) => { startAbs: number; endAbs: number };
  /** Spine of the activity's start day (a charge must not aim the lane spring elsewhere). */
  spineX: (ao: ActivityObject, startAbs: number) => number;
  /** A turned Line's whole path painted this frame (V3.4 T62); undefined when straight. */
  railOf?: (id: number) => PathPoint[] | undefined;
  /** Doing ends painted this frame, which the charge wraps. */
  wrapOf: (id: number) => { wrapStart: boolean; wrapEnd: boolean } | undefined;
  yView: (abs: number) => number;
  nowAbs: number;
  nowMs: number;
  colourFallback: string;
  metrics: DoingMetrics;
}

/** Charges of every Doing (sending), every Line containing now (planted) and every draining one. */
export function paintCharges(f: ChargeFrame) {
  for (const ao of f.candidates) {
    const sending = isDoingEnd(ao.end_at);
    const planted = !sending && lineContainsNow(ao);
    if (!sending && !planted && !hasDoingCharge(ao.id)) continue;
    const span = f.liveSpan(ao);
    const cx = f.spineX(ao, span.startAbs);
    const wrap = f.wrapOf(ao.id);
    paintDoingCharge({
      ctx: f.ctx,
      aoId: ao.id,
      colour: ao.colour || f.colourFallback,
      cx,
      y0: f.yView(span.startAbs),
      y1: f.yView(planted ? f.nowAbs : span.endAbs),
      wrapStart: wrap?.wrapStart ?? false,
      wrapEnd: wrap?.wrapEnd ?? false,
      nowMs: f.nowMs,
      metrics: f.metrics,
      sending: sending || planted,
      rail: f.railOf?.(ao.id),
    });
  }
}

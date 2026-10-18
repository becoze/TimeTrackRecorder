import type { ActivityObject } from "../models/types";
import {
  absoluteMinutes,
  fromAbsoluteMinutes,
  labelSegmentIndex,
  splitAbsSpan,
  utcIsoToLocalParts,
  type AoDaySegment,
} from "./aoInterval";
import { isDoingEnd, resolveEndAt } from "./doing";
import { JUNCTION_EPS } from "./junctionLayout";

/** Paint/hit/lane segment of one AO on one calendar day (manip-aware). */
export interface LiveSegment extends AoDaySegment {
  /** Span continues from the previous day — no start disc. */
  openTop: boolean;
  /** Span continues into the next day — no end disc. */
  openBottom: boolean;
  /** Only the longer segment of an overnight AO carries the topic label. */
  labelled: boolean;
  isDot: boolean;
}

/** An AO together with its segment on the day being painted / hit-tested. */
export interface DayEntry {
  ao: ActivityObject;
  seg: LiveSegment;
  /** Live span in absolute minutes (chronological). */
  startAbs: number;
  endAbs: number;
}

/** A span in absolute minutes from `origin`'s midnight. */
export interface AbsSpan {
  startAbs: number;
  endAbs: number;
}

/** Stored span in absolute minutes from `origin` (a Doing ends at `now`). */
export function storedSpanAbs(ao: ActivityObject, origin: string, now: Date = new Date()): AbsSpan {
  const start = utcIsoToLocalParts(ao.start_at);
  const end = utcIsoToLocalParts(resolveEndAt(ao.end_at, now));
  return {
    startAbs: absoluteMinutes(origin, start.date, start.minutes),
    endAbs: absoluteMinutes(origin, end.date, end.minutes),
  };
}

/** Split an absolute span into per-day segments (A′ ⇒ at most two). */
export function segmentsForSpan(origin: string, startAbs: number, endAbs: number): LiveSegment[] {
  if (endAbs - startAbs < JUNCTION_EPS) {
    const at = fromAbsoluteMinutes(origin, startAbs);
    return [
      {
        date: at.date,
        startMinutes: at.minutes,
        endMinutes: at.minutes,
        role: "full",
        openTop: false,
        openBottom: false,
        labelled: true,
        isDot: true,
      },
    ];
  }

  const segs: LiveSegment[] = splitAbsSpan(origin, startAbs, endAbs, JUNCTION_EPS).map((s) => ({
    ...s,
    labelled: false,
    isDot: false,
  }));
  const labelIdx = labelSegmentIndex(segs);
  for (let i = 0; i < segs.length; i++) {
    segs[i].labelled = i === labelIdx;
  }
  return segs;
}

/**
 * Activities by the local days they touch, built once per data / origin change so a frame
 * reads only the visible days (V3.3 T40). Doing activities end at now, so they are kept apart
 * and placed per frame.
 */
export interface DayIndex {
  byDate: Map<string, DayEntry[]>;
  doing: ActivityObject[];
  /** Store position of every activity (entries are merged back in this order). */
  order: Map<number, number>;
  byId: Map<number, ActivityObject>;
}

export function buildDayIndex(rows: ActivityObject[], origin: string): DayIndex {
  const byDate = new Map<string, DayEntry[]>();
  const doing: ActivityObject[] = [];
  const order = new Map<number, number>();
  const byId = new Map<number, ActivityObject>();
  rows.forEach((ao, i) => {
    order.set(ao.id, i);
    byId.set(ao.id, ao);
    if (isDoingEnd(ao.end_at)) {
      doing.push(ao);
      return;
    }
    const stored = storedSpanAbs(ao, origin);
    const startAbs = Math.min(stored.startAbs, stored.endAbs);
    const endAbs = Math.max(stored.startAbs, stored.endAbs);
    for (const seg of segmentsForSpan(origin, startAbs, endAbs)) {
      let list = byDate.get(seg.date);
      if (!list) {
        list = [];
        byDate.set(seg.date, list);
      }
      list.push({ ao, seg, startAbs, endAbs });
    }
  });
  return { byDate, doing, order, byId };
}

/**
 * The entries of `date`: its stored bucket with the `live` activities (dragged, settling,
 * Doing) placed at their live spans instead, in store order — the same list a scan of every
 * activity gives.
 */
export function dayEntriesFrom(
  index: DayIndex,
  origin: string,
  date: string,
  live: { ao: ActivityObject; span: AbsSpan }[],
): DayEntry[] {
  const liveIds = new Set(live.map((l) => l.ao.id));
  const entries = (index.byDate.get(date) ?? []).filter((en) => !liveIds.has(en.ao.id));
  for (const { ao, span } of live) {
    const seg = segmentsForSpan(origin, span.startAbs, span.endAbs).find((s) => s.date === date);
    if (seg) entries.push({ ao, seg, startAbs: span.startAbs, endAbs: span.endAbs });
  }
  if (live.length === 0) return entries;
  const pos = (id: number) => index.order.get(id) ?? Number.MAX_SAFE_INTEGER;
  return entries.sort((a, b) => pos(a.ao.id) - pos(b.ao.id));
}

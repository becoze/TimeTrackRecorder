import {
  aoDaySegments,
  aoDurationMinutes,
  isDotUtc,
} from "../timeline/aoInterval";
import type { ActivityObject } from "../models/types";

/** Minutes on the duration bar. Slot `DURATION_UNBOUNDED_SLOT` = no max. */
export const DURATION_MINUTE_CAP = 120;
export const DURATION_UNBOUNDED_SLOT = 121;

/** Value a screen passes in and gets back. The screen keeps its own list and runs `applyUsageFilter`. */
export type UsageFilterState = {
  dayFrom: string | null;
  dayTo: string | null;
  timeFrom: string | null;
  timeTo: string | null;
  includeLine: boolean;
  includeDot: boolean;
  durationMin: number | null;
  durationMax: number | null;
  selectedColours: string[];
};

export function emptyUsageFilter(): UsageFilterState {
  return {
    dayFrom: null,
    dayTo: null,
    timeFrom: null,
    timeTo: null,
    includeLine: true,
    includeDot: true,
    durationMin: null,
    durationMax: null,
    selectedColours: [],
  };
}

export function parseHm(raw: string | null): number | null {
  if (!raw) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 24 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function datesOverlap(
  a0: string,
  a1: string,
  b0: string,
  b1: string,
): boolean {
  return a0 <= b1 && a1 >= b0;
}

function rangesOverlap(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 && a1 > b0 || (a0 === a1 && a0 >= b0 && a0 <= b1);
}

export function applyUsageFilter(
  rows: ActivityObject[],
  filter: UsageFilterState,
): ActivityObject[] {
  const showLine = filter.includeLine || filter.includeDot;
  const showDot = filter.includeDot || filter.includeLine;
  const both =
    (filter.includeLine && filter.includeDot) ||
    (!filter.includeLine && !filter.includeDot);
  const t0 = parseHm(filter.timeFrom);
  const t1 = parseHm(filter.timeTo);
  const colourSet = new Set(
    filter.selectedColours.map((c) => c.toLowerCase()),
  );

  return rows.filter((ao) => {
    const isDot = isDotUtc(ao.start_at, ao.end_at);
    if (!both) {
      if (isDot && !showDot) return false;
      if (!isDot && !showLine) return false;
    }
    if (colourSet.size === 0) return false;
    const hex = (ao.colour ?? "").toLowerCase();
    if (!colourSet.has(hex)) return false;

    const segs = aoDaySegments(ao.start_at, ao.end_at);
    if (segs.length === 0) return false;

    if (filter.dayFrom && filter.dayTo) {
      const from = filter.dayFrom <= filter.dayTo ? filter.dayFrom : filter.dayTo;
      const to = filter.dayFrom <= filter.dayTo ? filter.dayTo : filter.dayFrom;
      const hit = segs.some((s) => datesOverlap(s.date, s.date, from, to));
      if (!hit) return false;
    }

    if (t0 != null && t1 != null) {
      const lo = Math.min(t0, t1);
      const hi = Math.max(t0, t1);
      const hit = segs.some((s) => {
        if (filter.dayFrom && filter.dayTo) {
          const from =
            filter.dayFrom <= filter.dayTo ? filter.dayFrom : filter.dayTo;
          const to =
            filter.dayFrom <= filter.dayTo ? filter.dayTo : filter.dayFrom;
          if (s.date < from || s.date > to) return false;
        }
        return rangesOverlap(s.startMinutes, s.endMinutes, lo, hi);
      });
      if (!hit) return false;
    }

    if (!isDot && (filter.durationMin != null || filter.durationMax != null)) {
      const dur = aoDurationMinutes(ao.start_at, ao.end_at);
      if (filter.durationMin != null && filter.durationMin > 0 && dur < filter.durationMin)
        return false;
      if (
        filter.durationMax != null &&
        filter.durationMax <= DURATION_MINUTE_CAP &&
        dur > filter.durationMax
      )
        return false;
    }

    return true;
  });
}

function normalizeHm(raw: string): string | null {
  const n = parseHm(raw);
  if (n == null) return null;
  const h = Math.floor(n / 60) % 24;
  const m = n % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Leave a day pair with exactly one date → copy it to the empty side. */
export function completeDayPair(
  from: string | null,
  to: string | null,
): { dayFrom: string | null; dayTo: string | null } {
  if (from && !to) return { dayFrom: from, dayTo: from };
  if (to && !from) return { dayFrom: to, dayTo: to };
  return { dayFrom: from, dayTo: to };
}

/** Leave a time pair with exactly one valid time → 00:00 / 23:59. */
export function completeTimePair(
  from: string | null,
  to: string | null,
): { timeFrom: string | null; timeTo: string | null } {
  const a = from ? normalizeHm(from) : null;
  const b = to ? normalizeHm(to) : null;
  if (a && !b) return { timeFrom: a, timeTo: "23:59" };
  if (b && !a) return { timeFrom: "00:00", timeTo: b };
  return { timeFrom: a, timeTo: b };
}

/** Reset set for the colour row: one seed colour plus the strokes already on the list. */
export function defaultSelectedColours(
  seedColour: string | null,
  usedStrokes: string[],
): string[] {
  const set = new Set<string>();
  if (seedColour) set.add(seedColour.toUpperCase());
  for (const c of usedStrokes) {
    if (c) set.add(c.toUpperCase());
  }
  return [...set];
}

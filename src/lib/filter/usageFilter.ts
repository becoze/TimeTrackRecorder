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

type DayRange = { from: string; to: string };
type SegmentList = ReturnType<typeof aoDaySegments>;

/** The picked day pair in order, or null when either side is empty. */
function orderedDays(filter: UsageFilterState): DayRange | null {
  if (!filter.dayFrom || !filter.dayTo) return null;
  return filter.dayFrom <= filter.dayTo
    ? { from: filter.dayFrom, to: filter.dayTo }
    : { from: filter.dayTo, to: filter.dayFrom };
}

/** Line only → Lines, Dot only → Dots, both or neither ticked → everything. */
function matchesType(isDot: boolean, filter: UsageFilterState): boolean {
  if (filter.includeLine === filter.includeDot) return true;
  return isDot ? filter.includeDot : filter.includeLine;
}

/** Some day segment of the activity falls in the picked days. */
function matchesDays(segs: SegmentList, days: DayRange | null): boolean {
  if (!days) return true;
  return segs.some((s) => datesOverlap(s.date, s.date, days.from, days.to));
}

/** Some day segment (inside the picked days, if any) overlaps the time window `lo`–`hi`. */
function matchesTimeWindow(
  segs: SegmentList,
  days: DayRange | null,
  timeWindow: { lo: number; hi: number } | null,
): boolean {
  if (!timeWindow) return true;
  return segs.some((s) => {
    if (days && (s.date < days.from || s.date > days.to)) return false;
    return rangesOverlap(s.startMinutes, s.endMinutes, timeWindow.lo, timeWindow.hi);
  });
}

/** Lines only: within the min (if above 0) and the max (if not the unbounded slot). */
function matchesDuration(ao: ActivityObject, isDot: boolean, filter: UsageFilterState): boolean {
  if (isDot || (filter.durationMin == null && filter.durationMax == null)) return true;
  const dur = aoDurationMinutes(ao.start_at, ao.end_at);
  if (filter.durationMin != null && filter.durationMin > 0 && dur < filter.durationMin) {
    return false;
  }
  return !(
    filter.durationMax != null &&
    filter.durationMax <= DURATION_MINUTE_CAP &&
    dur > filter.durationMax
  );
}

export function applyUsageFilter(
  rows: ActivityObject[],
  filter: UsageFilterState,
): ActivityObject[] {
  const t0 = parseHm(filter.timeFrom);
  const t1 = parseHm(filter.timeTo);
  const timeWindow = t0 != null && t1 != null ? { lo: Math.min(t0, t1), hi: Math.max(t0, t1) } : null;
  const days = orderedDays(filter);
  const colourSet = new Set(
    filter.selectedColours.map((c) => c.toLowerCase()),
  );

  return rows.filter((ao) => {
    const isDot = isDotUtc(ao.start_at, ao.end_at);
    if (!matchesType(isDot, filter)) return false;
    if (!colourSet.has((ao.colour ?? "").toLowerCase())) return false;
    const segs = aoDaySegments(ao.start_at, ao.end_at);
    if (segs.length === 0) return false;
    return (
      matchesDays(segs, days) &&
      matchesTimeWindow(segs, days, timeWindow) &&
      matchesDuration(ao, isDot, filter)
    );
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

/** A day set on one side (V3.4 T53 Q6): the pair stays in order, swapping when the two cross. */
export function setDayPair(
  from: string | null,
  to: string | null,
  which: "from" | "to",
  iso: string,
): { dayFrom: string | null; dayTo: string | null } {
  const a = which === "from" ? iso : from;
  const b = which === "to" ? iso : to;
  if (a && b && a > b) return { dayFrom: b, dayTo: a };
  return { dayFrom: a, dayTo: b };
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

/**
 * True when the filter narrows the list (V3.2 T26 Q8): a field differs from the empty filter, or
 * the colours differ from the reset set. The funnel shows it in Red.
 */
export function isUsageFilterApplied(f: UsageFilterState, defaultColours: string[]): boolean {
  const empty = emptyUsageFilter();
  const keys = (Object.keys(empty) as (keyof UsageFilterState)[]).filter((k) => k !== "selectedColours");
  if (keys.some((k) => f[k] !== empty[k])) return true;
  const picked = new Set(f.selectedColours.map((c) => c.toUpperCase()));
  const reset = new Set(defaultColours.map((c) => c.toUpperCase()));
  return picked.size !== reset.size || [...reset].some((c) => !picked.has(c));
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

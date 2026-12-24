/**
 * AO interval helpers (V2.2 T03).
 *
 * Storage: UTC ISO instants `start_at` / `end_at` (…Z), or `end_at === "open"` (Doing).
 * UI: OS-local calendar days + minutes-of-day.
 * Display: unlimited multi-day / ≥24h segments.
 */

import { resolveEndAt, isDoingEnd } from "./doing";

import {
  MINUTES_PER_DAY,
  addDays,
  daysBetween,
  formatLocalDate,
  formatMinutesToTime,
  parseLocalDate,
} from "./timeMath";

const DOT_EPS = 1e-6;

/** Local calendar date + minutes-of-day from a UTC ISO instant. */
export function utcIsoToLocalParts(iso: string): {
  date: string;
  minutes: number;
} {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid UTC instant: ${iso}`);
  }
  return {
    date: formatLocalDate(d),
    minutes: minutesOfLocalDay(d),
  };
}

function minutesOfLocalDay(d: Date): number {
  return (
    d.getHours() * 60 +
    d.getMinutes() +
    d.getSeconds() / 60 +
    d.getMilliseconds() / 60000
  );
}

/** Local date + minutes-of-day → UTC ISO (Z). Minutes may be 1440 (= next midnight). */
export function localDateMinutesToUtcIso(
  date: string,
  minutes: number,
): string {
  const d = parseLocalDate(date);
  d.setHours(0, 0, 0, 0);
  d.setMinutes(Math.round(minutes));
  return d.toISOString();
}

export function aoLocalStartDate(start_at: string): string {
  return utcIsoToLocalParts(start_at).date;
}

export function aoLocalEndDate(end_at: string, now: Date = new Date()): string {
  return utcIsoToLocalParts(resolveEndAt(end_at, now)).date;
}

export function isDotUtc(start_at: string, end_at: string): boolean {
  if (isDoingEnd(end_at)) return false;
  return Math.abs(Date.parse(end_at) - Date.parse(start_at)) < 1000;
}

export type AoKind = "line" | "dot" | "doing";

/** How an activity is marked off the canvas (V3.2 T26, CHK-2): a running Doing, else a Dot, else a Line. */
export function aoKind(start_at: string, end_at: string): AoKind {
  if (isDoingEnd(end_at)) return "doing";
  return isDotUtc(start_at, end_at) ? "dot" : "line";
}

/** True when start and end fall on different local calendar days. */
export function isCrossLocalDay(start_at: string, end_at: string): boolean {
  if (isDotUtc(start_at, end_at)) return false;
  return aoLocalStartDate(start_at) !== aoLocalEndDate(end_at);
}

/** Duration in minutes (dots → 0). Doing uses now as end. */
export function aoDurationMinutes(
  start_at: string,
  end_at: string,
  now: Date = new Date(),
): number {
  const ms = Date.parse(resolveEndAt(end_at, now)) - Date.parse(start_at);
  if (!Number.isFinite(ms) || Math.abs(ms) < 1000) return 0;
  return Math.round(ms / 60000);
}

export interface AoDaySegment {
  date: string;
  startMinutes: number;
  endMinutes: number;
  role: "full" | "start-stub" | "end-stub" | "mid-stub";
}

/** Paint / hit / lane segments for one AO (1..N local days). */
export function aoDaySegments(
  start_at: string,
  end_at: string,
  now: Date = new Date(),
): AoDaySegment[] {
  const start = utcIsoToLocalParts(start_at);
  const end = utcIsoToLocalParts(resolveEndAt(end_at, now));
  if (isDotUtc(start_at, end_at)) {
    return [
      {
        date: start.date,
        startMinutes: start.minutes,
        endMinutes: start.minutes,
        role: "full",
      },
    ];
  }

  const origin = start.date;
  let startAbs = absoluteMinutes(origin, start.date, start.minutes);
  let endAbs = absoluteMinutes(origin, end.date, end.minutes);
  if (endAbs < startAbs) {
    const t = startAbs;
    startAbs = endAbs;
    endAbs = t;
  }

  return splitAbsSpan(origin, startAbs, endAbs, DOT_EPS).map(
    ({ openTop: _top, openBottom: _bottom, ...seg }) => seg,
  );
}

/**
 * A span in absolute minutes from `origin`'s midnight, split at local midnights. Pieces
 * shorter than `eps` are dropped; `openTop` / `openBottom` say the span continues past the day.
 */
export function splitAbsSpan(
  origin: string,
  startAbs: number,
  endAbs: number,
  eps: number,
): (AoDaySegment & { openTop: boolean; openBottom: boolean })[] {
  const segs: (AoDaySegment & { openTop: boolean; openBottom: boolean })[] = [];
  const firstDay = Math.floor(startAbs / MINUTES_PER_DAY);
  const lastDay = Math.ceil(endAbs / MINUTES_PER_DAY) - 1;
  for (let i = firstDay; i <= lastDay; i++) {
    const dayStart = i * MINUTES_PER_DAY;
    const s = Math.max(startAbs, dayStart) - dayStart;
    const e = Math.min(endAbs, dayStart + MINUTES_PER_DAY) - dayStart;
    if (e - s < eps) continue;
    const openTop = startAbs < dayStart - eps;
    const openBottom = endAbs > dayStart + MINUTES_PER_DAY + eps;
    let role: AoDaySegment["role"] = "full";
    if (openTop && openBottom) role = "mid-stub";
    else if (openTop) role = "end-stub";
    else if (openBottom) role = "start-stub";
    segs.push({ date: addDays(origin, i), startMinutes: s, endMinutes: e, role, openTop, openBottom });
  }
  return segs;
}

/** Which segment should carry the topic label (longer stub wins). */
export function labelSegmentIndex(segments: AoDaySegment[]): number {
  if (segments.length <= 1) return 0;
  let best = 0;
  let bestLen = -1;
  for (let i = 0; i < segments.length; i++) {
    const len = segments[i].endMinutes - segments[i].startMinutes;
    if (len > bestLen) {
      bestLen = len;
      best = i;
    }
  }
  return best;
}

/** Absolute minutes from originDate's midnight. */
export function absoluteMinutes(
  originDate: string,
  date: string,
  minutes: number,
): number {
  return daysBetween(originDate, date) * MINUTES_PER_DAY + minutes;
}

export function fromAbsoluteMinutes(
  originDate: string,
  abs: number,
): { date: string; minutes: number } {
  let a = abs;
  let idx = Math.floor(a / MINUTES_PER_DAY);
  let minutes = a - idx * MINUTES_PER_DAY;
  if (minutes < 0) {
    idx -= 1;
    minutes += MINUTES_PER_DAY;
  }
  if (minutes > MINUTES_PER_DAY) {
    idx += Math.floor(minutes / MINUTES_PER_DAY);
    minutes = minutes % MINUTES_PER_DAY;
  }
  return { date: addDays(originDate, idx), minutes };
}

/**
 * Encode two endpoints into UTC storage.
 * Chronological order (swaps if needed). No duration clamp (T04).
 */
export function encodeChronologicalSpan(
  originDate: string,
  aDate: string,
  aMinutes: number,
  bDate: string,
  bMinutes: number,
): { start_at: string; end_at: string } {
  let aAbs = absoluteMinutes(originDate, aDate, aMinutes);
  let bAbs = absoluteMinutes(originDate, bDate, bMinutes);
  if (bAbs < aAbs) {
    const t = aAbs;
    aAbs = bAbs;
    bAbs = t;
  }
  const start = fromAbsoluteMinutes(originDate, aAbs);
  const end = fromAbsoluteMinutes(originDate, bAbs);
  return {
    start_at: localDateMinutesToUtcIso(start.date, start.minutes),
    end_at: localDateMinutesToUtcIso(end.date, end.minutes),
  };
}

export interface EditorEndpoint {
  date: string;
  time: string;
  instant: number;
}

/** The editor accepts local clock text through 24:00 and keeps minute precision. */
export function editorEndpoint(rawDate: string, rawTime: string): EditorEndpoint | null {
  const date = rawDate.trim();
  const clock = /^(\d{1,2}:\d{2})(?::\d{2})?$/.exec(rawTime.trim());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !clock) return null;
  const time = clock[1].padStart(5, "0");
  const instant = Date.parse(`${date}T${time}:00`);
  return Number.isNaN(instant) ? null : { date, time, instant };
}

/** Encode local date+minutes as given (no swap, no clamp). */
export function encodeLocalEndpoints(
  startDate: string,
  startMinutes: number,
  endDate: string,
  endMinutes: number,
): { start_at: string; end_at: string } {
  return {
    start_at: localDateMinutesToUtcIso(startDate, startMinutes),
    end_at: localDateMinutesToUtcIso(endDate, endMinutes),
  };
}

/** AOs that should appear when painting/hit-testing calendar day `viewDate`. */
export function aoTouchesDate(
  start_at: string,
  end_at: string,
  viewDate: string,
): boolean {
  return aoDaySegments(start_at, end_at).some((s) => s.date === viewDate);
}

/** HH:MM local labels for editor hydrate. */
export function aoLocalTimeLabels(
  start_at: string,
  end_at: string,
  now: Date = new Date(),
): { start_time: string; end_time: string } {
  const s = utcIsoToLocalParts(start_at);
  const e = utcIsoToLocalParts(resolveEndAt(end_at, now));
  return {
    start_time: formatMinutesToTime(s.minutes),
    end_time: formatMinutesToTime(e.minutes),
  };
}

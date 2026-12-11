/** Timeline time / geometry helpers (local calendar dates). */

const MIN_ZOOM = 5;
export const MAX_ZOOM = 200;
export const DEFAULT_ZOOM = 100;
export const ZOOM_STEP = 5;

/**
 * At 100% zoom, one calendar day spans this many viewport heights.
 * Viewport-relative so desktop and phone share the same density rule.
 * 6 since V3.4 T60 (was 3): the old 200% is the new 100%, so the default view snaps to 1 minute.
 */
export const DAY_VIEWPORTS_AT_100 = 6;

export const MINUTES_PER_DAY = 24 * 60;
const HOURS_PER_DAY = 24;

/** A one-click zoom (V3.4 T77 Q10): its %, about how many hours a canvas shows, and whether it is the default. */
export interface ZoomPreset {
  zoom: number;
  hours: number;
  isDefault: boolean;
}

/** The developer's presets: the % and the hours they named (a canvas shows 400 ÷ % hours). */
const ZOOM_PRESETS: readonly { zoom: number; hours: number }[] = [
  { zoom: 35, hours: 12 },
  { zoom: 65, hours: 6 },
  { zoom: 100, hours: 4 },
  { zoom: 200, hours: 2 },
];

/** The presets, with a canvas's own default added when it is not one (the sandbox's 150%, Q11). */
export function zoomPresets(defaultZoom: number): ZoomPreset[] {
  const rows = ZOOM_PRESETS.some((p) => p.zoom === defaultZoom)
    ? [...ZOOM_PRESETS]
    : [...ZOOM_PRESETS, { zoom: defaultZoom, hours: Math.round((2400 / DAY_VIEWPORTS_AT_100 / defaultZoom) * 10) / 10 }];
  return rows.sort((a, b) => a.zoom - b.zoom).map((p) => ({ ...p, isDefault: p.zoom === defaultZoom }));
}

export function clampZoom(percent: number, max = MAX_ZOOM): number {
  const stepped = Math.round(percent / ZOOM_STEP) * ZOOM_STEP;
  return Math.min(max, Math.max(MIN_ZOOM, stepped));
}

/** Full-day pixel height at the given zoom + viewport. */
export function dayHeightPx(
  zoomPercent: number,
  viewportHeight: number,
): number {
  const vh = Math.max(1, viewportHeight);
  return vh * DAY_VIEWPORTS_AT_100 * (zoomPercent / 100);
}

export function hourHeightPx(
  zoomPercent: number,
  viewportHeight: number,
): number {
  return dayHeightPx(zoomPercent, viewportHeight) / HOURS_PER_DAY;
}

/** Local calendar date as YYYY-MM-DD. */
export function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function addDays(iso: string, delta: number): string {
  const d = parseLocalDate(iso);
  d.setDate(d.getDate() + delta);
  return formatLocalDate(d);
}

export function todayLocal(): string {
  return formatLocalDate(new Date());
}

/** Minutes since local midnight [0, 1440). */
export function minutesOfDay(d: Date = new Date()): number {
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

/** Parse "HH:MM" or "HH:MM:SS" → minutes since midnight. */
export function parseTimeToMinutes(time: string): number {
  const [h, m, s] = time.split(":").map(Number);
  return h * 60 + (m || 0) + (s || 0) / 60;
}

export function formatHourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

export function formatWeekdayShort(iso: string): string {
  const d = parseLocalDate(iso);
  return d.toLocaleDateString(undefined, { weekday: "short" });
}

/** Whole days between two YYYY-MM-DD strings (b - a). */
export function daysBetween(a: string, b: string): number {
  const ms = parseLocalDate(b).getTime() - parseLocalDate(a).getTime();
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

function yForDayIndex(
  dayIndex: number,
  zoomPercent: number,
  viewportHeight: number,
): number {
  return dayIndex * dayHeightPx(zoomPercent, viewportHeight);
}

export function yWithinDay(
  minutes: number,
  zoomPercent: number,
  viewportHeight: number,
): number {
  const clamped = Math.min(MINUTES_PER_DAY, Math.max(0, minutes));
  return (
    (clamped / MINUTES_PER_DAY) * dayHeightPx(zoomPercent, viewportHeight)
  );
}

/** Absolute Y from origin for a date + minutes-of-day. */
export function absoluteY(
  originDate: string,
  date: string,
  minutes: number,
  zoomPercent: number,
  viewportHeight: number,
): number {
  const idx = daysBetween(originDate, date);
  return (
    yForDayIndex(idx, zoomPercent, viewportHeight) +
    yWithinDay(minutes, zoomPercent, viewportHeight)
  );
}

export function dateAndMinutesAtY(
  originDate: string,
  y: number,
  zoomPercent: number,
  viewportHeight: number,
): { date: string; minutes: number } {
  const dayH = dayHeightPx(zoomPercent, viewportHeight);
  const idx = Math.floor(y / dayH);
  const within = y - idx * dayH;
  const minutes = (within / dayH) * MINUTES_PER_DAY;
  return { date: addDays(originDate, idx), minutes };
}

/**
 * Hour-label / tick density from pixel height per hour.
 * Keeps axis readable from phone (short vh) to desktop.
 */
export function hourLabelStep(hourHeight: number): number {
  if (hourHeight < 16) return 6;
  if (hourHeight < 22) return 3;
  if (hourHeight < 28) return 2;
  return 1;
}

export function showHalfHourTicks(hourHeight: number): boolean {
  return hourHeight >= 40;
}

/**
 * Day-browse progress `p` centres `(p + 0.5)` days (noon when `p` is whole).
 * Snap that centre to the nearest hour. 24:00 rolls to the next midnight.
 */
export function snapProgressToHour(p: number): {
  progress: number;
  dayIndex: number;
  minutes: number;
} {
  const dayIndex = Math.round(p);
  const minutesRaw = (p - dayIndex + 0.5) * MINUTES_PER_DAY;
  let hour = Math.round(minutesRaw / 60);
  if (hour < 0) hour = 0;
  if (hour > 24) hour = 24;
  if (hour >= 24) {
    return {
      dayIndex: dayIndex + 1,
      minutes: 0,
      progress: dayIndex + 0.5,
    };
  }
  const minutes = hour * 60;
  return {
    dayIndex,
    minutes,
    progress: dayIndex + minutes / MINUTES_PER_DAY - 0.5,
  };
}

/** The canvas snap unit where a minute is tall enough to aim at, and off the canvas (V3.4 T60). */
export const FINE_SNAP_MINUTES = 1;
/** The canvas snap unit when zoomed out past the cut-off. */
const COARSE_SNAP_MINUTES = 5;
/** A minute at least this many pixels tall snaps to `FINE_SNAP_MINUTES`. */
const FINE_SNAP_MIN_PX = 1.5;

/** The canvas snap unit at this hour height: 1 minute where a minute can be aimed at, else 5. */
export function snapStepFor(hourHeight: number): number {
  return hourHeight / 60 >= FINE_SNAP_MIN_PX ? FINE_SNAP_MINUTES : COARSE_SNAP_MINUTES;
}

/** Snap minutes-of-day to a grid; result in [0, 1440]. */
export function snapMinutes(
  minutes: number,
  step: number = FINE_SNAP_MINUTES,
): number {
  const snapped = Math.round(minutes / step) * step;
  return Math.min(MINUTES_PER_DAY, Math.max(0, snapped));
}

/** Format minutes-of-day as HH:MM (allows 24:00). */
export function formatMinutesToTime(minutes: number): string {
  const total = Math.min(MINUTES_PER_DAY, Math.max(0, Math.round(minutes)));
  if (total === MINUTES_PER_DAY) return "24:00";
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

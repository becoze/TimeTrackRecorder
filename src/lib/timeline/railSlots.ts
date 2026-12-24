// Day rail slots and the camera a rail drives (V3.3 T42). One rail component shows either
// axis: Home's dates or the sandbox's Day 1–7; the slots are its only data difference.
import type { Ref } from "vue";
import { addDays, daysBetween, formatLocalDate, formatWeekdayShort, MINUTES_PER_DAY, minutesOfDay, parseLocalDate } from "./timeMath";

/** Days shown either side of the focus (7 slots). */
export const RAIL_RADIUS = 3;

/** One slot. `value` is the day a click jumps to; null = an empty slot outside the range. */
export interface RailSlot<V> {
  /** Vue key: Home keys by date (elements travel with the day), Group by offset (they stay). */
  key: string | number;
  offset: number;
  value: V | null;
  label: string;
  /** Small label under the number (Home: the month on every 1st). */
  sub: string | null;
  /** Label above the number while the day is focused, the stamp's (Home: its 3-letter month; Group: none). */
  stamp: string | null;
  weekday?: string;
  aria: string;
}

/** What a rail needs from its camera (both cameras provide it). */
export interface RailCamera<V> {
  railSlide?: Readonly<Ref<number>>;
  dayPickActive: Readonly<Ref<boolean>>;
  dayBrowseProgress: Readonly<Ref<number>>;
  viewportHeight: Readonly<Ref<number>>;
  enterDayPick: (targetZoomPercent: number) => void;
  exitDayPick: (after?: V) => void;
  exitDayPickAtCentreHour: () => void;
  nudgeDayBrowse: (deltaDays: number, motion?: "slide") => void;
  settleDayBrowse: (onRest?: () => void) => void;
  syncDayBrowseFromFocus: () => void;
}

/** The stamp's month: three letters ("Sep"), shared with the month picker's hand-off (V3.2 T29). */
export function railMonth(iso: string): string {
  return parseLocalDate(iso).toLocaleDateString("en-US", { month: "short" });
}

/** Home's clock is measured in local days from the selected station. Each midnight begins a new interval. */
export function railTimeOffset(focusIso: string, now: Date): number {
  return daysBetween(focusIso, formatLocalDate(now)) + minutesOfDay(now) / MINUTES_PER_DAY;
}

/** Seven centred stations with a full day at each end. Follow the fractional drag and return spring. */
export function elapsedRailFraction(timeOffset: number, slide: number): number {
  const intervals = 2 * (RAIL_RADIUS + 1);
  return Math.max(0, Math.min(1, 0.5 + (timeOffset - slide) / intervals));
}

/** Keep the departing dates until they leave the view. The seven regular slots never resize. */
export function dateRailSlots(focusIso: string, extra = 0): RailSlot<string>[] {
  const slots: RailSlot<string>[] = [];
  const first = -RAIL_RADIUS + Math.min(0, extra);
  const last = RAIL_RADIUS + Math.max(0, extra);
  for (let offset = first; offset <= last; offset++) {
    const iso = addDays(focusIso, offset);
    const label = iso.slice(-2);
    const stamp = railMonth(iso);
    slots.push({
      key: iso,
      offset,
      value: iso,
      label,
      sub: label === "01" ? stamp : null,
      stamp,
      weekday: extra || !offset ? formatWeekdayShort(iso) : undefined,
      aria: iso,
    });
  }
  return slots;
}

/** Group: Day 1–`spanDays` around the focus; empty slots outside the span. */
export function dayRailSlots(focusDay: number, spanDays: number): RailSlot<number>[] {
  const slots: RailSlot<number>[] = [];
  for (let offset = -RAIL_RADIUS; offset <= RAIL_RADIUS; offset++) {
    const day = focusDay + offset;
    const inSpan = day >= 1 && day <= spanDays;
    slots.push({
      key: offset,
      offset,
      value: inSpan ? day : null,
      label: inSpan ? String(day) : "",
      sub: null,
      stamp: null,
      aria: inSpan ? `Day ${day}` : "",
    });
  }
  return slots;
}

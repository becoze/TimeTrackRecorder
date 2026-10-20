// Day rail slots and the camera a rail drives (V3.3 T42). One rail component shows either
// axis: Home's dates or the sandbox's Day 1–7; the slots are its only data difference.
import type { Ref } from "vue";
import { addDays, parseLocalDate } from "./timeMath";

/** Days shown either side of the focus (7 slots). */
export const RAIL_RADIUS = 3;

/** One slot. `value` is the day a click jumps to; null = an empty slot outside the range. */
export interface RailSlot<V> {
  /** Vue key: Home keys by date (elements travel with the day), Group by offset (they stay). */
  key: string | number;
  offset: number;
  value: V | null;
  label: string;
  /** Small label under the number (Home: the month on the focus and on every 1st). */
  sub: string | null;
  aria: string;
}

/** What a rail needs from its camera (both cameras provide it). */
export interface RailCamera<V> {
  dayPickActive: Readonly<Ref<boolean>>;
  dayBrowseProgress: Readonly<Ref<number>>;
  viewportHeight: Readonly<Ref<number>>;
  enterDayPick: (targetZoomPercent: number) => void;
  exitDayPick: (after?: V) => void;
  exitDayPickAtCentreHour: () => void;
  nudgeDayBrowse: (deltaDays: number) => void;
  settleDayBrowse: (onRest?: () => void) => void;
  syncDayBrowseFromFocus: () => void;
}

/** Home: the dates around the focus, "05" with the month under the focus and every 1st. */
export function dateRailSlots(focusIso: string): RailSlot<string>[] {
  const slots: RailSlot<string>[] = [];
  for (let offset = -RAIL_RADIUS; offset <= RAIL_RADIUS; offset++) {
    const iso = addDays(focusIso, offset);
    const d = parseLocalDate(iso);
    const showMonth = offset === 0 || d.getDate() === 1;
    slots.push({
      key: iso,
      offset,
      value: iso,
      label: String(d.getDate()).padStart(2, "0"),
      sub: showMonth ? d.toLocaleDateString("en-GB", { month: "short" }) : null,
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
      aria: inSpan ? `Day ${day}` : "",
    });
  }
  return slots;
}

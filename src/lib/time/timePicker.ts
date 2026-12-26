/**
 * The time picker's rules (V3.4 T52), kept out of `ui/TimePicker.vue` so they can be tested.
 * Three modes: Rest shows the value; Scroll and Type edit a private draft (minutes of the day),
 * which reaches the caller once, on confirm (Q4). The value is "HH:MM", 00:00–23:59, or null
 * where the caller allows empty (Q3).
 */
import { GROUP_MAX_ABS_MIN } from "../timeline/group";
import { formatMinutesToTime } from "../timeline/timeMath";

export type PickerMode = "rest" | "scroll" | "type";
export const FIELD_MAX = { hours: 23, minutes: 59 } as const;
export const DURATION_HOURS = GROUP_MAX_ABS_MIN / 60;

export function durationValue(minutes: number, allowZero: boolean) {
  const min = allowZero ? 0 : 1;
  return Number.isInteger(minutes) && minutes >= min && minutes <= GROUP_MAX_ABS_MIN ? minutes : null;
}

export type PickerField = keyof typeof FIELD_MAX;

export type PickerState = {
  mode: PickerMode;
  /** Minutes of the day being edited; the caller's value is untouched until confirm. */
  draft: number;
  /** The segment being typed in (Type) or the wheel with focus (Scroll). */
  field: PickerField;
};

const LAST_MINUTE = FIELD_MAX.hours * 60 + FIELD_MAX.minutes;

/** "HH:MM" → minutes of the day; empty or unreadable opens at 00:00 (Q3c). */
export function toMinutes(value: string | null): number {
  const m = value ? /^(\d{1,2}):(\d{2})$/.exec(value.trim()) : null;
  if (!m) return 0;
  return Math.min(LAST_MINUTE, Number(m[1]) * 60 + Math.min(FIELD_MAX.minutes, Number(m[2])));
}

export function toHm(minutes: number): string {
  return formatMinutesToTime(Math.min(LAST_MINUTE, Math.max(0, minutes)));
}

export function restState(value: string | null): PickerState {
  return { mode: "rest", draft: toMinutes(value), field: "hours" };
}

export function openPicker(value: string | null, mode: "scroll" | "type"): PickerState {
  return { mode, draft: toMinutes(value), field: "hours" };
}

/** The mode button: Scroll ⇄ Type, keeping the draft (Q2). */
export function switchMode(state: PickerState): PickerState {
  if (state.mode === "rest") return state;
  return { ...state, mode: state.mode === "scroll" ? "type" : "scroll" };
}

/**
 * Confirm or cancel, back to Rest. `emit` is the value to hand the caller, only when a confirm
 * changed it: Esc keeps the value from before opening (Q2b), and an unchanged confirm writes nothing.
 * An empty picker closed still at 00:00, where it opened, stays empty (A4).
 */
export function closePicker(
  state: PickerState,
  how: "confirm" | "cancel",
  value: string | null,
): { state: PickerState; emit?: string } {
  const next = changedValue(state.draft, value, how);
  return { state: restState(next ?? value), emit: next };
}

function changedValue(draft: number, value: string | null, how: "confirm" | "cancel"): string | undefined {
  if (how === "cancel" || (value == null && draft === 0)) return undefined;
  const out = toHm(draft);
  return out === value ? undefined : out;
}

export function hoursOf(minutes: number): number {
  return Math.floor(minutes / 60);
}

export function minutesOf(minutes: number): number {
  return minutes % 60;
}

export function withHours(minutes: number, hours: number): number {
  return hours * 60 + minutesOf(minutes);
}

export function withMinutes(minutes: number, mins: number): number {
  return hoursOf(minutes) * 60 + mins;
}

/**
 * What a segment keeps from typing: digits only, at most two; over the field's maximum it clamps
 * to it and reports `over`, for the shake (Q3b).
 */
export function typeDigits(raw: string, field: PickerField, elapsed = false): { text: string; value: number; over: boolean } {
  const long = elapsed && field === "hours";
  const text = raw.replace(/\D/g, "").slice(long ? -3 : -2);
  const max = long ? DURATION_HOURS : FIELD_MAX[field];
  const n = text === "" ? 0 : Number(text);
  if (elapsed && n > max) return { text, value: n, over: true };
  if (n > max) return { text: String(max), value: max, over: true };
  return { text, value: n, over: false };
}

/** Hours move on to minutes after two digits, or after one that no second digit can follow (3–9) (Q9a). */
export function shouldAdvance(text: string, elapsed = false): boolean {
  if (elapsed) return text.length >= 3 || Number(text) * 10 > DURATION_HOURS;
  return text.length >= 2 || (text.length === 1 && Number(text) > 2);
}

/**
 * ↑ / ↓ in a field: hours by 1, minutes to the next mark of `step` in that direction; both wrap
 * within their field, as the native input did (Q9a).
 */
export function stepField(minutes: number, field: PickerField, dir: 1 | -1, step: number, elapsed = false): number {
  if (elapsed && field === "hours") return withHours(minutes, Math.max(0, Math.min(DURATION_HOURS, hoursOf(minutes) + dir)));
  if (field === "hours") return withHours(minutes, (hoursOf(minutes) + dir + 24) % 24);
  const m = minutesOf(minutes);
  const mark = dir > 0 ? Math.floor(m / step) * step + step : Math.ceil(m / step) * step - step;
  return withMinutes(minutes, (mark + 60) % 60);
}

/**
 * Scroll grows the field `reach` px up and down around its row (Q6). Near the edge of what can be
 * seen (its scrolling pane, else the window) it moves by the returned px to stay inside (A1).
 */
export function growShift(
  field: { top: number; bottom: number },
  area: { top: number; bottom: number },
  reach: number,
): number {
  const over = field.top - reach - area.top;
  if (over < 0) return -over;
  const under = area.bottom - (field.bottom + reach);
  return under < 0 ? under : 0;
}

/** The minute wheel moves by `step` (Q3b): its rows, and the row a minute sits on. */
export function minuteRows(step: number): number {
  return Math.floor(60 / step);
}

export function minuteRow(mins: number, step: number): number {
  return Math.round(mins / step) % minuteRows(step);
}

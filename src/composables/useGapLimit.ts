import { useSetting } from "./useSetting";

const GAP_LIMIT_KEY = "gap_limit_hours";
const DEFAULT_HOURS = 9;
const MAX_HOURS = 24;

/** The quick choices of the longest gap a ghost offers to fill (Settings, V3.4 T80 Q7), in hours; 0 = no ghosts. */
export const GAP_LIMIT_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 1, label: "1" },
  { value: 3, label: "3" },
  { value: 6, label: "6" },
  { value: 9, label: "9" },
];

function parseHours(raw: string | null): number {
  const hours = raw?.trim() ? Number(raw) : DEFAULT_HOURS;
  return Number.isInteger(hours) && hours >= 0 && hours <= MAX_HOURS ? hours : DEFAULT_HOURS;
}

/** The hours typed in the box, as it is left (Q22): the nearest whole number from 1 to 24; not a number, the last value. */
export function hoursFromBox(text: string, last: number): number {
  const typed = text.trim() ? Number(text) : NaN;
  return Number.isNaN(typed) ? last : Math.min(MAX_HOURS, Math.max(1, Math.round(typed)));
}

const setting = useSetting<number>(GAP_LIMIT_KEY, parseHours, String);

export function useGapLimit() {
  return {
    gapHours: setting.value,
    load: setting.load,
    /** Saves; on failure the value reverts and the error is thrown. */
    setGapHours: setting.set,
  };
}

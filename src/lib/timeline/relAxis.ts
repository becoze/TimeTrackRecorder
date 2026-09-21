import { MINUTES_PER_DAY } from "./timeMath";

/** Hour tick on the relative axis: `0h`, then `1d 10h` (not `34h`). */
export function formatRelHourLabel(absMin: number): string {
  const total = Math.max(0, absMin);
  const d = Math.floor(total / MINUTES_PER_DAY);
  const h = Math.floor((total - d * MINUTES_PER_DAY) / 60);
  if (d === 0) return `${h}h`;
  return `${d}d ${h}h`;
}

/** Pane / ghost stamp with minutes: `0h`, `1h 05m`, `1 day and 1h 40m`. */
export function formatRelStamp(absMin: number): string {
  const total = Math.max(0, Math.round(absMin));
  const d = Math.floor(total / MINUTES_PER_DAY);
  const rem = total - d * MINUTES_PER_DAY;
  const h = Math.floor(rem / 60);
  const m = rem % 60;
  const hm = m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, "0")}m`;
  if (d === 0) return hm;
  if (d === 1) return `1 day and ${hm}`;
  return `${d} days and ${hm}`;
}

export function formatRelDayLabel(dayIndex: number): string {
  return `Day ${dayIndex + 1}`;
}

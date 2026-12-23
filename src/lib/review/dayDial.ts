import { MINUTES_PER_DAY, parseTimeToMinutes } from "../timeline/timeMath";
import { formatDuration, type DayActivityRow } from "./daySummary";

/** Positions inside a square, in percent. Midnight is at the top. */
function point(minute: number, radius: number): string {
  const angle = minute * 2 * Math.PI / MINUTES_PER_DAY;
  return `${(50 + radius * Math.sin(angle)).toFixed(3)}% ${(50 - radius * Math.cos(angle)).toFixed(3)}%`;
}

/** Trace the outer edge clockwise, then the inner edge back to the start.
 * Four degrees per chord keeps even a full day within a tenth of a pixel at 312px. */
export function arcClip(startMinute: number, endMinute: number, innerRadius: number, outerRadius: number): string {
  const span = Math.max(0, Math.min(MINUTES_PER_DAY, endMinute - startMinute));
  const steps = Math.max(1, Math.ceil(span / 16));
  const times = Array.from({ length: steps + 1 }, (_, i) => startMinute + i * span / steps);
  const outer = times.map((t) => point(t, outerRadius));
  const inner = times.reverse().map((t) => point(t, innerRadius));
  return `polygon(${outer.concat(inner).join(", ")})`;
}

export function activityTitle(row: DayActivityRow): string {
  const start = `${row.topic || "Untitled"} · ${row.start_time}`;
  return row.kind === "dot" ? `${start} · Dot` : `${start} – ${row.end_time} · ${formatDuration(row.durationMinutes)}`;
}

/** Adjacent intervals can share the outer ring. Simultaneous activities move inward. */
export function dialSegments(rows: DayActivityRow[]) {
  const through: number[] = [];
  const placed = rows.map((row) => {
    const start = parseTimeToMinutes(row.start_time);
    const end = parseTimeToMinutes(row.end_time);
    const free = through.findIndex((minute) => minute <= start);
    const lane = free === -1 ? through.length : free;
    through[lane] = Math.max(start + 1, end);
    return { row, lane, start, end };
  });
  // Keep the hour marks clear even when many Lines overlap.
  const pitch = Math.min(5.6, 10.8 / Math.max(1, through.length));
  const width = pitch * 0.86;
  return placed.map(({ row, lane, start, end }) => {
    const radius = 47.6 - lane * pitch;
    const clip = row.kind === "dot"
      ? `circle(${width / 2}% at ${point(start, radius - width / 2)})`
      : arcClip(start, Math.max(start + 1, end), radius - width, radius);
    return { row, clip };
  });
}

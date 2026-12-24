import { MINUTES_PER_DAY, parseTimeToMinutes } from "../timeline/timeMath";
import { formatDuration, type DayActivityRow } from "./daySummary";
import { clockRing, type ClockSkin } from "./clockSkin";

/** Positions inside a square, in percent. Midnight is at the top. */
function point(minute: number, radius: number, along = 0): string {
  const angle = minute * 2 * Math.PI / MINUTES_PER_DAY;
  const x = 50 + radius * Math.sin(angle) + along * Math.cos(angle);
  const y = 50 - radius * Math.cos(angle) + along * Math.sin(angle);
  return `${x.toFixed(3)}% ${y.toFixed(3)}%`;
}

/** Semicircle from the outer edge inwards at the end, reversed at the start. */
function tip(minute: number, centre: number, radius: number, depth: number) {
  return Array.from({ length: 9 }, (_, i) => {
    const turn = (i + 1) * Math.PI / 10;
    return point(minute, centre + radius * Math.cos(turn), depth * Math.sin(turn));
  });
}

/** Trace the outer edge clockwise, then the inner edge back to the start.
 * Four degrees per chord keeps even a full day within a tenth of a pixel at 312px. */
export function arcClip(startMinute: number, endMinute: number, innerRadius: number, outerRadius: number, round = false): string {
  const span = Math.max(0, Math.min(MINUTES_PER_DAY, endMinute - startMinute));
  // The tangent at each end stays on the real activity boundary. A very short
  // interval keeps its full width and tapers into a small oval.
  const centre = (outerRadius + innerRadius) / 2;
  const half = (outerRadius - innerRadius) / 2;
  const rate = 2 * Math.PI / MINUTES_PER_DAY;
  const inset = round && span < MINUTES_PER_DAY ? Math.min(span / 2, Math.asin(half / centre) / rate) : 0;
  const steps = Math.max(1, Math.ceil(span / 16));
  const times = Array.from({ length: steps + 1 }, (_, i) => startMinute + inset + i * (span - 2 * inset) / steps);
  const outer = times.map((t) => point(t, outerRadius));
  const inner = times.reverse().map((t) => point(t, innerRadius));
  if (inset) {
    const depth = Math.sqrt(innerRadius * outerRadius) * Math.tan(inset * rate);
    outer.push(...tip(startMinute + span - inset, centre, half, depth));
    inner.push(...tip(startMinute + inset, centre, -half, -depth));
  }
  return `polygon(${outer.concat(inner).join(", ")})`;
}

export function activityTitle(row: DayActivityRow): string {
  const start = `${row.topic || "Untitled"} · ${row.start_time}`;
  return row.kind === "dot" ? `${start} · Dot` : `${start} – ${row.end_time} · ${formatDuration(row.durationMinutes)}`;
}

/** Adjacent intervals can share the outer ring. Simultaneous activities move inward. */
export function dialSegments(rows: DayActivityRow[], skin: ClockSkin = "Original") {
  const through: number[] = [];
  const placed = rows.map((row) => {
    const start = parseTimeToMinutes(row.start_time);
    const end = parseTimeToMinutes(row.end_time);
    const free = through.findIndex((minute) => minute <= start);
    const lane = free === -1 ? through.length : free;
    through[lane] = Math.max(start + 1, end);
    return { row, lane, start, end };
  });
  // Keep the tracks outside the face. Original keeps the existing lane spacing.
  const ring = clockRing(skin);
  const space = skin === "Original" ? 10.8 : ring.outer - 38;
  const pitch = Math.min(ring.width + 0.8, space / Math.max(1, through.length));
  const width = Math.min(ring.width, pitch * 0.86);
  return placed.map(({ row, lane, start, end }) => {
    const radius = ring.outer - lane * pitch;
    const clip = row.kind === "dot"
      ? `circle(${width / 2}% at ${point(start, radius - width / 2)})`
      : arcClip(start, Math.max(start + 1, end), radius - width, radius, skin === "Tide" || skin === "Orbit");
    return { row, clip };
  });
}
